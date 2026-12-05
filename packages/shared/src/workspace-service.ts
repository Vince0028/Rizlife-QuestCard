import { prisma } from "./db";
import { computeLeaderboard } from "./leaderboard";
import {
  getSectionDigestQueue,
  maybeTriggerThresholdDigest,
  sendSectionDigest,
} from "./digest";
import { TEMP_PASSWORD_TTL_MS, generateTemporaryPassword, hashPassword } from "./password";
import {
  generateTrackerCsv,
  generateTrackerWorkbook,
  parseStudentImportFile,
} from "./excel";
import {
  createQuestCardSchema,
  createSectionSchema,
  createStudentSchema,
  notifyStudentSchema,
  type NotifyStudentInput,
  questPayloadSchema,
  reviewSubmissionSchema,
  setStudentsExemptSchema,
  studentCardCustomizationSchema,
  submitQuestSchema,
  updateSectionSettingsSchema,
  updateStudentSchema,
  validateSubmissionUrl,
} from "./validation";
import {
  DEFAULT_QUEST_CARD_PRESET,
  DEFAULT_STAMPS,
  DEFAULT_STAMP_ID,
  getCardThemePreset,
  getStampPreset,
} from "./quest-card-presets";
import { sendStudentReminderEmail, sendTemporaryPasswordEmail } from "./brevo";
import type { RoleValue, SessionPayload, SubmissionStatusValue } from "./types";

const GENERIC_SERVER_ERROR =
  "Something went wrong on the server. Please try again, or contact the RizLife administrator if it keeps happening.";

/**
 * Maps a thrown error to an HTTP status + client-safe message. Errors thrown on purpose
 * carry `status` and a user-facing message. Prisma (and adapter) constraint errors map
 * to 404/409. Anything else is logged server-side and returned as a generic 500, so
 * database or internal details never reach the browser.
 */
export function toWorkspaceError(err: unknown): { status: number; message: string } {
  const e = (typeof err === "object" && err !== null ? err : {}) as {
    status?: unknown;
    code?: unknown;
    message?: unknown;
  };
  if (typeof e.status === "number" && e.status >= 400 && e.status < 600) {
    return {
      status: e.status,
      message: typeof e.message === "string" ? e.message : "Request failed.",
    };
  }
  if (e.code === "P2002") {
    return { status: 409, message: "A record with these details already exists." };
  }
  if (e.code === "P2025") {
    return { status: 404, message: "That record no longer exists. Refresh and try again." };
  }
  if (e.code === "P2003") {
    return {
      status: 409,
      message: "This change conflicts with related records. Refresh and try again.",
    };
  }
  console.error("[RizLife] Unhandled workspace error:", err);
  return { status: 500, message: GENERIC_SERVER_ERROR };
}

/** Thrown for request problems the user can fix (default 400). */
export function clientError(message: string, status = 400) {
  return Object.assign(new Error(message), { status });
}

/**
 * Gives an account a fresh random temporary password: forced change at next sign-in,
 * expires after TEMP_PASSWORD_TTL_MS, and ends every existing session. Returns the
 * plain password exactly once (it's only stored hashed).
 */
export async function issueTemporaryPassword(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw clientError("User not found.", 404);
  const temporaryPassword = generateTemporaryPassword();
  const expiresAt = new Date(Date.now() + TEMP_PASSWORD_TTL_MS);
  await prisma.user.update({
    where: { id: user.id },
    data: {
      passwordHash: await hashPassword(temporaryPassword),
      mustChangePassword: true,
      tempPasswordExpiresAt: expiresAt,
      sessionVersion: (user.sessionVersion ?? 0) + 1,
      failedLoginCount: 0,
      lockedUntil: null,
    },
  });
  return { temporaryPassword, expiresAt: expiresAt.toISOString() };
}

/** The global allowed student email domain (Admin settings), e.g. "student.apc.edu.ph". */
async function getAllowedStudentDomain(): Promise<string> {
  const settings = await prisma.systemSetting.findUnique({ where: { id: "global" } });
  return (settings?.allowedStudentDomain ?? "student.apc.edu.ph")
    .trim()
    .toLowerCase()
    .replace(/^@/, "");
}

function parseOptionalDate(value: string | null | undefined, label: string): Date | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw clientError(`${label} is not a valid date.`);
  return d;
}

function assertDateOrder(start: Date | null, deadline: Date | null) {
  if (start && deadline && deadline.getTime() < start.getTime()) {
    throw clientError("The deadline can't be before the start date.");
  }
}

/**
 * Teachers may only manage students enrolled in their own sections. A student who is
 * also enrolled in another teacher's (or an unassigned) section is "shared": their
 * password, email and Student ID can only be changed by an admin.
 */
async function getStudentScopeForTeacher(targetId: string, actor: SessionPayload) {
  const enrollments = await prisma.enrollment.findMany({
    where: { studentId: targetId },
    include: {
      section: { select: { teacherId: true, coTeachers: { select: { teacherId: true } } } },
    },
  });
  return {
    inMySection: enrollments.some((e) => isSectionTeacher(e.section, actor.userId)),
    shared: enrollments.some((e) => !isSectionTeacher(e.section, actor.userId)),
  };
}

/** Prisma `where` for sections a teacher teaches, as primary or as co-teacher. */
export function sectionsTaughtByWhere(userId: string) {
  return {
    OR: [{ teacherId: userId }, { coTeachers: { some: { teacherId: userId } } }],
  };
}

/** True when `userId` is the section's primary teacher or one of its co-teachers. */
export function isSectionTeacher(
  section: { teacherId: string | null; coTeachers?: { teacherId: string }[] },
  userId: string
) {
  return (
    section.teacherId === userId ||
    (section.coTeachers ?? []).some((c) => c.teacherId === userId)
  );
}

const coTeachersInclude = {
  coTeachers: {
    select: {
      teacherId: true,
      teacher: { select: { id: true, firstName: true, lastName: true, email: true } },
    },
    orderBy: { assignedAt: "asc" as const },
  },
};

/**
 * Admin only: replaces a section's co-teacher list. Ids must be active TEACHER/ADMIN
 * accounts; the primary teacher is dropped from the list (it already has access).
 */
async function setSectionCoTeachers(
  sectionId: string,
  primaryTeacherId: string | null,
  coTeacherIds: string[]
) {
  const wanted = [...new Set(coTeacherIds.map((id) => id.trim()))].filter(
    (id) => id && id !== primaryTeacherId
  );
  if (wanted.length > 0) {
    const valid = await prisma.user.findMany({
      where: { id: { in: wanted }, role: { in: ["TEACHER", "ADMIN"] } },
      select: { id: true },
    });
    if (valid.length !== wanted.length) {
      throw clientError("Every co-teacher must be an existing teacher account.");
    }
  }
  const existing = await prisma.sectionTeacher.findMany({
    where: { sectionId },
    select: { id: true, teacherId: true },
  });
  const toRemove = existing.filter((e) => !wanted.includes(e.teacherId)).map((e) => e.id);
  if (toRemove.length > 0) {
    await prisma.sectionTeacher.deleteMany({ where: { id: { in: toRemove } } });
  }
  const have = new Set(existing.map((e) => e.teacherId));
  for (const teacherId of wanted) {
    if (!have.has(teacherId)) {
      await prisma.sectionTeacher.create({ data: { sectionId, teacherId } });
    }
  }
}

export async function assertSectionAccess(
  sectionId: string,
  user: SessionPayload
) {
  const section = await prisma.section.findUnique({
    where: { id: sectionId },
    include: {
      teacher: {
        select: { id: true, firstName: true, lastName: true, email: true },
      },
      ...coTeachersInclude,
    },
  });

  if (!section) {
    throw Object.assign(new Error("Section not found."), { status: 404 });
  }

  if (user.role !== "ADMIN" && !isSectionTeacher(section, user.userId)) {
    throw Object.assign(new Error("Forbidden: You do not manage this section."), {
      status: 403,
    });
  }

  return section;
}

export async function listManageableSections(user: SessionPayload) {
  const where = user.role === "ADMIN" ? {} : sectionsTaughtByWhere(user.userId);
  return prisma.section.findMany({
    where,
    include: {
      teacher: {
        select: { id: true, firstName: true, lastName: true, email: true },
      },
      ...coTeachersInclude,
      _count: {
        select: { enrollments: true, quests: true },
      },
    },
    orderBy: [{ term: "desc" }, { code: "asc" }],
  });
}

/**
 * Ensures a section always has at least 1 default QuestCard initialized.
 * Returns all quest cards for the section ordered with the default card first.
 */
export async function ensureDefaultQuestCardForSection(sectionId: string) {
  let cards = await prisma.questCard.findMany({
    where: { sectionId },
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
  });

  if (cards.length === 0) {
    const created = await prisma.questCard.create({
      data: {
        sectionId,
        title: DEFAULT_QUEST_CARD_PRESET.title,
        subtitle: DEFAULT_QUEST_CARD_PRESET.subtitle,
        description: DEFAULT_QUEST_CARD_PRESET.description,
        defaultStampId: DEFAULT_QUEST_CARD_PRESET.defaultStampId,
        themePreset: DEFAULT_QUEST_CARD_PRESET.themePreset,
        isDefault: true,
      },
    });
    cards = [created];
  }

  return cards;
}

export async function createManagedQuestCard(
  rawBody: unknown,
  user: SessionPayload
) {
  const parsed = createQuestCardSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw clientError(
      parsed.error.issues[0]?.message || "Invalid quest card input.",
      400
    );
  }

  const {
    sectionId,
    title,
    subtitle,
    description,
    defaultStampId,
    themePreset,
    isDefault,
  } = parsed.data;

  await assertSectionAccess(sectionId, user);
  await ensureDefaultQuestCardForSection(sectionId);

  const validStamp = getStampPreset(defaultStampId);
  const validTheme = getCardThemePreset(themePreset);

  if (isDefault) {
    await prisma.questCard.updateMany({
      where: { sectionId, isDefault: true },
      data: { isDefault: false },
    });
  }

  const card = await prisma.questCard.create({
    data: {
      sectionId,
      title,
      subtitle,
      description: description?.trim() || null,
      defaultStampId: validStamp.id,
      themePreset: validTheme.id,
      isDefault: Boolean(isDefault),
    },
  });

  return {
    id: card.id,
    sectionId: card.sectionId,
    title: card.title,
    subtitle: card.subtitle,
    description: card.description,
    defaultStampId: card.defaultStampId,
    themePreset: card.themePreset,
    isDefault: card.isDefault,
    createdAt: card.createdAt.toISOString(),
  };
}

export async function deleteManagedQuestCard(
  questCardId: string,
  user: SessionPayload
) {
  const card = await prisma.questCard.findUnique({ where: { id: questCardId } });
  if (!card) {
    throw clientError("Quest card not found.", 404);
  }
  await assertSectionAccess(card.sectionId, user);

  if (card.isDefault) {
    throw clientError(
      "The default quest card cannot be deleted. Create another card or set another card as default first.",
      400
    );
  }

  await prisma.questCard.delete({ where: { id: questCardId } });
  return { deleted: true };
}

export async function saveStudentQuestCardCustomization(params: {
  studentUserId: string;
  rawBody: unknown;
}) {
  const parsed = studentCardCustomizationSchema.safeParse(params.rawBody);
  if (!parsed.success) {
    throw clientError(
      parsed.error.issues[0]?.message || "Invalid card customization settings.",
      400
    );
  }

  const {
    sectionId,
    questCardId,
    themePreset,
    outerBgColor,
    surfaceBgColor,
    accentColor,
    borderStyle,
    bannerStyle,
    showWatermark,
  } = parsed.data;

  const enrollment = await prisma.enrollment.findUnique({
    where: {
      studentId_sectionId: { studentId: params.studentUserId, sectionId },
    },
  });
  if (!enrollment) {
    throw clientError("You are not enrolled in this section.", 403);
  }

  const card = await prisma.questCard.findUnique({ where: { id: questCardId } });
  if (!card || card.sectionId !== sectionId) {
    throw clientError("Quest card not found in this section.", 404);
  }

  const saved = await prisma.studentQuestCardCustomization.upsert({
    where: {
      studentId_questCardId: {
        studentId: params.studentUserId,
        questCardId,
      },
    },
    update: {
      themePreset,
      outerBgColor,
      surfaceBgColor,
      accentColor,
      borderStyle,
      bannerStyle,
      showWatermark,
    },
    create: {
      studentId: params.studentUserId,
      questCardId,
      themePreset,
      outerBgColor,
      surfaceBgColor,
      accentColor,
      borderStyle,
      bannerStyle,
      showWatermark,
    },
  });

  return {
    themePreset: saved.themePreset,
    outerBgColor: saved.outerBgColor,
    surfaceBgColor: saved.surfaceBgColor,
    accentColor: saved.accentColor,
    borderStyle: saved.borderStyle,
    bannerStyle: saved.bannerStyle,
    showWatermark: saved.showWatermark,
  };
}

export async function resetStudentQuestCardCustomization(params: {
  studentUserId: string;
  sectionId: string;
  questCardId: string;
}) {
  const enrollment = await prisma.enrollment.findUnique({
    where: {
      studentId_sectionId: {
        studentId: params.studentUserId,
        sectionId: params.sectionId,
      },
    },
  });
  if (!enrollment) {
    throw clientError("You are not enrolled in this section.", 403);
  }

  await prisma.studentQuestCardCustomization.deleteMany({
    where: {
      studentId: params.studentUserId,
      questCardId: params.questCardId,
    },
  });

  const card = await prisma.questCard.findUnique({
    where: { id: params.questCardId },
  });
  const baseTheme = getCardThemePreset(card?.themePreset);

  return {
    themePreset: baseTheme.themePreset,
    outerBgColor: baseTheme.outerBgColor,
    surfaceBgColor: baseTheme.surfaceBgColor,
    accentColor: baseTheme.accentColor,
    borderStyle: baseTheme.borderStyle,
    bannerStyle: baseTheme.bannerStyle,
    showWatermark: baseTheme.showWatermark,
  };
}

export async function getSectionWorkspaceData(
  sectionId: string,
  user: SessionPayload
) {
  const section = await assertSectionAccess(sectionId, user);

  const [questCards, quests, enrollments, submissions, digestQueue, digestLogs, lastSentLog] =
    await Promise.all([
      ensureDefaultQuestCardForSection(sectionId),
      prisma.quest.findMany({
        where: { sectionId },
        orderBy: { taskNumber: "asc" },
      }),
      prisma.enrollment.findMany({
        where: { sectionId },
        include: {
          student: {
            select: {
              id: true,
              studentId: true,
              firstName: true,
              middleName: true,
              lastName: true,
              email: true,
              courseCode: true,
              mustChangePassword: true,
              tempPasswordSentAt: true,
              isActive: true,
            },
          },
        },
        orderBy: [{ student: { lastName: "asc" } }, { student: { firstName: "asc" } }],
      }),
      prisma.submission.findMany({
        where: { quest: { sectionId } },
        include: {
          quest: { select: { id: true, taskNumber: true, title: true } },
          stampedBy: { select: { firstName: true, lastName: true } },
          student: {
            select: {
              id: true,
              studentId: true,
              firstName: true,
              middleName: true,
              lastName: true,
              courseCode: true,
              email: true,
            },
          },
        },
        orderBy: [{ submittedAt: "asc" }],
      }),
      getSectionDigestQueue(sectionId),
      // htmlPreview is loaded on demand (getDigestLogPreview) so the workspace payload
      // and the Supabase adapter cache don't carry 15 full email bodies.
      prisma.emailDigestLog.findMany({
        where: { sectionId },
        orderBy: { sentAt: "desc" },
        take: 15,
        select: {
          id: true,
          recipientEmail: true,
          subject: true,
          submissionCount: true,
          triggerType: true,
          deliveryStatus: true,
          errorMessage: true,
          sentAt: true,
        },
      }),
      prisma.emailDigestLog.findFirst({
        where: { sectionId, deliveryStatus: "SENT" },
        orderBy: { sentAt: "desc" },
        select: { sentAt: true },
      }),
    ]);

  const students = enrollments.map((e) => ({
    ...e.student,
    tempPasswordSentAt: e.student.tempPasswordSentAt
      ? e.student.tempPasswordSentAt instanceof Date
        ? e.student.tempPasswordSentAt.toISOString()
        : String(e.student.tempPasswordSentAt)
      : null,
    finalsTrack: e.finalsTrack,
    assignedModuleTitle: e.assignedModuleTitle,
    assignedModuleUrl: e.assignedModuleUrl,
    isExempt: e.isExempt ?? false,
  }));
  const leaderboard = computeLeaderboard(
    students.map((s) => ({
      id: s.id,
      studentId: s.studentId,
      firstName: s.firstName,
      middleName: s.middleName,
      lastName: s.lastName,
      courseCode: s.courseCode,
    })),
    submissions.map((sub) => ({
      studentId: sub.studentId,
      questId: sub.questId,
      status: sub.status as SubmissionStatusValue,
      firstSubmittedAt: sub.firstSubmittedAt,
      submittedAt: sub.submittedAt,
      stampedAt: sub.stampedAt,
      exempted: sub.exempted ?? false,
    })),
    quests.length
  );

  return {
    section: {
      id: section.id,
      code: section.code,
      name: section.name,
      term: section.term,
      teacherId: section.teacherId,
      teacherName: section.teacher
        ? `${section.teacher.firstName} ${section.teacher.lastName}`
        : "Unassigned (Assign Teacher)",
      teacherEmail: section.teacher?.email ?? "",
      coTeachers: section.coTeachers.map((c) => ({
        id: c.teacher.id,
        name: `${c.teacher.firstName} ${c.teacher.lastName}`,
        email: c.teacher.email,
      })),
      leaderboardVisible: section.leaderboardVisible,
      digestThreshold: section.digestThreshold,
      digestEnabled: section.digestEnabled,
      // Latest digest actually emailed (Section.lastDigestSentAt is the last *attempt*).
      lastDigestSentAt: lastSentLog ? lastSentLog.sentAt.toISOString() : null,
    },
    questCards: questCards.map((c) => ({
      id: c.id,
      sectionId: c.sectionId,
      title: c.title,
      subtitle: c.subtitle,
      description: c.description,
      defaultStampId: c.defaultStampId,
      themePreset: c.themePreset,
      isDefault: c.isDefault,
      createdAt: c.createdAt.toISOString(),
    })),
    defaultStamps: DEFAULT_STAMPS,
    quests: quests.map((q) => ({
      id: q.id,
      sectionId: q.sectionId,
      questCardId: q.questCardId ?? null,
      taskNumber: q.taskNumber,
      title: q.title,
      description: q.description,
      category: q.category,
      openlearningUrl: q.openlearningUrl,
      startDate: q.startDate ? q.startDate.toISOString() : null,
      deadline: q.deadline ? q.deadline.toISOString() : null,
      exemptForMarked: q.exemptForMarked ?? false,
    })),
    students,
    submissions: submissions.map((s) => ({
      id: s.id,
      questId: s.questId,
      studentId: s.studentId,
      submissionUrl: s.submissionUrl,
      studentNote: s.studentNote,
      status: s.status as SubmissionStatusValue,
      stampId: s.stampId ?? null,
      teacherFeedback: s.teacherFeedback,
      firstSubmittedAt: s.firstSubmittedAt
        ? s.firstSubmittedAt.toISOString()
        : null,
      submittedAt: s.submittedAt ? s.submittedAt.toISOString() : null,
      stampedAt: s.stampedAt ? s.stampedAt.toISOString() : null,
      stampedByName: s.stampedBy
        ? `${s.stampedBy.firstName} ${s.stampedBy.lastName}`
        : null,
      includedInDigest: s.includedInDigest,
      exempted: s.exempted ?? false,
      quest: s.quest,
      student: s.student,
    })),
    leaderboard,
    digestQueue,
    digestLogs: digestLogs.map((l) => ({
      id: l.id,
      recipientEmail: l.recipientEmail,
      subject: l.subject,
      submissionCount: l.submissionCount,
      triggerType: l.triggerType,
      deliveryStatus: l.deliveryStatus,
      errorMessage: l.errorMessage,
      sentAt: l.sentAt.toISOString(),
    })),
  };
}

export async function createManagedSection(
  rawBody: unknown,
  user: SessionPayload
) {
  const parsed = createSectionSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw Object.assign(
      new Error(parsed.error.issues[0]?.message || "Invalid section input."),
      { status: 400 }
    );
  }

  const settings = await prisma.systemSetting.findUnique({
    where: { id: "global" },
  });

  const teacherId: string | null =
    user.role === "ADMIN"
      ? parsed.data.teacherId?.trim() || null
      : user.userId;

  const term = parsed.data.term || settings?.activeTerm || "Term 2 AY 2026-2027";
  const digestThreshold =
    parsed.data.digestThreshold ?? settings?.defaultDigestThreshold ?? 20;

  const section = await prisma.section.create({
    data: {
      code: parsed.data.code.toUpperCase(),
      name: parsed.data.name,
      term,
      teacherId,
      digestThreshold,
      leaderboardVisible: false,
      digestEnabled: true,
    },
  });
  if (user.role === "ADMIN" && parsed.data.coTeacherIds?.length) {
    await setSectionCoTeachers(section.id, teacherId, parsed.data.coTeacherIds);
  }
  return section;
}

export async function updateManagedSection(
  sectionId: string,
  rawBody: unknown,
  user: SessionPayload
) {
  await assertSectionAccess(sectionId, user);
  const parsed = updateSectionSettingsSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw Object.assign(
      new Error(parsed.error.issues[0]?.message || "Invalid section settings."),
      { status: 400 }
    );
  }

  const data: Record<string, unknown> = {};
  if (parsed.data.leaderboardVisible !== undefined)
    data.leaderboardVisible = parsed.data.leaderboardVisible;
  if (parsed.data.digestEnabled !== undefined)
    data.digestEnabled = parsed.data.digestEnabled;
  if (parsed.data.digestThreshold !== undefined)
    data.digestThreshold = parsed.data.digestThreshold;
  if (parsed.data.code !== undefined) data.code = parsed.data.code.toUpperCase();
  if (parsed.data.name !== undefined) data.name = parsed.data.name;
  if (parsed.data.term !== undefined) data.term = parsed.data.term;
  if (user.role === "ADMIN" && parsed.data.teacherId !== undefined)
    data.teacherId = parsed.data.teacherId?.trim() || null;

  const updated = await prisma.section.update({
    where: { id: sectionId },
    data,
  });

  if (user.role === "ADMIN") {
    if (parsed.data.coTeacherIds !== undefined) {
      await setSectionCoTeachers(sectionId, updated.teacherId, parsed.data.coTeacherIds);
    } else if (updated.teacherId) {
      // A co-teacher promoted to primary shouldn't also stay listed as co-teacher.
      await prisma.sectionTeacher.deleteMany({
        where: { sectionId, teacherId: updated.teacherId },
      });
    }
  }
  return updated;
}

function normalizeOptionalReferenceUrl(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim() || "";
  if (!trimmed) return null;
  // Auto-prepend https:// when a teacher pastes a bare domain like www.openlearning.com/...
  const withScheme =
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) || !trimmed.includes(".")
      ? trimmed
      : `https://${trimmed}`;
  const check = validateSubmissionUrl(withScheme);
  if (!check.valid) {
    throw Object.assign(
      new Error(
        check.error ||
          "Reference URL must be a valid http:// or https:// link (e.g. https://www.openlearning.com/...)."
      ),
      { status: 400 }
    );
  }
  return check.normalizedUrl;
}

export async function createManagedQuest(
  rawBody: unknown,
  user: SessionPayload
) {
  const parsed = questPayloadSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw Object.assign(
      new Error(parsed.error.issues[0]?.message || "Invalid quest fields."),
      { status: 400 }
    );
  }

  await assertSectionAccess(parsed.data.sectionId, user);

  const openlearningUrl = normalizeOptionalReferenceUrl(parsed.data.openlearningUrl);

  const maxQuest = await prisma.quest.findFirst({
    where: { sectionId: parsed.data.sectionId },
    orderBy: { taskNumber: "desc" },
    select: { taskNumber: true },
  });

  const taskNumber = parsed.data.taskNumber ?? (maxQuest?.taskNumber ?? 0) + 1;
  if (parsed.data.taskNumber !== undefined) {
    const clash = await prisma.quest.findFirst({
      where: { sectionId: parsed.data.sectionId, taskNumber },
      select: { id: true },
    });
    if (clash) {
      throw clientError(
        `Task #${taskNumber} already exists in this section. Pick another number.`,
        409
      );
    }
  }

  const startDate = parseOptionalDate(parsed.data.startDate, "Start date");
  const deadline = parseOptionalDate(parsed.data.deadline, "Deadline");
  assertDateOrder(startDate, deadline);

  return prisma.quest.create({
    data: {
      sectionId: parsed.data.sectionId,
      questCardId: parsed.data.questCardId || null,
      taskNumber,
      title: parsed.data.title,
      description: parsed.data.description,
      category: parsed.data.category,
      openlearningUrl,
      startDate,
      deadline,
      exemptForMarked: parsed.data.exemptForMarked ?? false,
    },
  });
}

export async function updateManagedQuest(
  questId: string,
  rawBody: unknown,
  user: SessionPayload
) {
  const existing = await prisma.quest.findUnique({ where: { id: questId } });
  if (!existing) {
    throw Object.assign(new Error("Quest not found."), { status: 404 });
  }
  await assertSectionAccess(existing.sectionId, user);

  const parsed = questPayloadSchema
    .omit({ sectionId: true })
    .partial()
    .safeParse(rawBody);
  if (!parsed.success) {
    throw Object.assign(
      new Error(parsed.error.issues[0]?.message || "Invalid quest update."),
      { status: 400 }
    );
  }

  const openlearningUrl =
    parsed.data.openlearningUrl !== undefined
      ? normalizeOptionalReferenceUrl(parsed.data.openlearningUrl)
      : existing.openlearningUrl;

  const startDate =
    parsed.data.startDate !== undefined
      ? parseOptionalDate(parsed.data.startDate, "Start date")
      : existing.startDate;
  const deadline =
    parsed.data.deadline !== undefined
      ? parseOptionalDate(parsed.data.deadline, "Deadline")
      : existing.deadline;
  assertDateOrder(startDate, deadline);

  // Un-exempting a task takes back the Auto Stamps it produced (real stamps stay).
  if (parsed.data.exemptForMarked === false && existing.exemptForMarked) {
    await removeAutoStamps({ sectionId: existing.sectionId, questIds: [questId] });
  }

  return prisma.quest.update({
    where: { id: questId },
    data: {
      ...(parsed.data.exemptForMarked !== undefined && {
        exemptForMarked: parsed.data.exemptForMarked,
      }),
      ...(parsed.data.title !== undefined && { title: parsed.data.title }),
      ...(parsed.data.description !== undefined && {
        description: parsed.data.description,
      }),
      ...(parsed.data.category !== undefined && {
        category: parsed.data.category,
      }),
      ...(parsed.data.openlearningUrl !== undefined && { openlearningUrl }),
      ...(parsed.data.startDate !== undefined && { startDate }),
      ...(parsed.data.deadline !== undefined && { deadline }),
    },
  });
}

export async function reorderManagedQuest(
  questId: string,
  direction: "UP" | "DOWN",
  user: SessionPayload
) {
  const quest = await prisma.quest.findUnique({ where: { id: questId } });
  if (!quest) {
    throw Object.assign(new Error("Quest not found."), { status: 404 });
  }
  await assertSectionAccess(quest.sectionId, user);

  const sibling = await prisma.quest.findFirst({
    where: {
      sectionId: quest.sectionId,
      taskNumber:
        direction === "UP"
          ? { lt: quest.taskNumber }
          : { gt: quest.taskNumber },
    },
    orderBy: { taskNumber: direction === "UP" ? "desc" : "asc" },
  });

  if (!sibling) return { swapped: false };

  await prisma.$transaction(async (tx) => {
    await tx.quest.update({
      where: { id: quest.id },
      data: { taskNumber: -9999 },
    });
    await tx.quest.update({
      where: { id: sibling.id },
      data: { taskNumber: quest.taskNumber },
    });
    await tx.quest.update({
      where: { id: quest.id },
      data: { taskNumber: sibling.taskNumber },
    });
  });

  return { swapped: true };
}

export async function deleteManagedQuest(questId: string, user: SessionPayload) {
  const quest = await prisma.quest.findUnique({ where: { id: questId } });
  if (!quest) {
    throw Object.assign(new Error("Quest not found."), { status: 404 });
  }
  await assertSectionAccess(quest.sectionId, user);

  await prisma.$transaction(async (tx) => {
    await tx.quest.delete({ where: { id: questId } });
    const remaining = await tx.quest.findMany({
      where: { sectionId: quest.sectionId },
      orderBy: { taskNumber: "asc" },
    });
    for (let i = 0; i < remaining.length; i++) {
      if (remaining[i].taskNumber !== i + 1) {
        await tx.quest.update({
          where: { id: remaining[i].id },
          data: { taskNumber: i + 1 },
        });
      }
    }
  });

  return { deleted: true };
}

export async function reviewOrStampSubmission(
  rawBody: unknown,
  user: SessionPayload
) {
  const parsed = reviewSubmissionSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw Object.assign(
      new Error(parsed.error.issues[0]?.message || "Invalid review payload."),
      { status: 400 }
    );
  }

  const { questId, studentId, action, stampId, teacherFeedback, submissionUrl } =
    parsed.data;

  const quest = await prisma.quest.findUnique({ where: { id: questId } });
  if (!quest) {
    throw Object.assign(new Error("Quest not found."), { status: 404 });
  }
  await assertSectionAccess(quest.sectionId, user);

  // Teachers can't edit a student's link through review; still reject a malformed one.
  const trimmedUrl = submissionUrl?.trim();
  if (trimmedUrl) {
    const check = validateSubmissionUrl(trimmedUrl);
    if (!check.valid) {
      throw Object.assign(new Error(check.error || "Invalid URL"), { status: 400 });
    }
  }

  const existing = await prisma.submission.findUnique({
    where: { questId_studentId: { questId, studentId } },
  });

  if (action === "STAMP" || action === "NEEDS_REVISION") {
    if (
      !existing ||
      existing.status === "NOT_STARTED" ||
      !existing.submissionUrl?.trim()
    ) {
      throw Object.assign(
        new Error(
          "Cannot stamp this task yet because the student has not submitted an OpenLearning link."
        ),
        { status: 400 }
      );
    }
  }

  if (action === "STAMP" && existing?.status === "STAMPED") {
    throw Object.assign(
      new Error("This task has already been stamped."),
      { status: 409 }
    );
  }

  const now = new Date();

  if (action === "STAMP" && existing) {
    const resolvedStampId = stampId
      ? getStampPreset(stampId).id
      : existing.stampId
      ? getStampPreset(existing.stampId).id
      : await resolveDefaultStampId(quest);
    return prisma.submission.update({
      where: { id: existing.id },
      data: {
        status: "STAMPED",
        exempted: false,
        stampId: resolvedStampId,
        teacherFeedback: teacherFeedback ?? existing.teacherFeedback ?? null,
        firstSubmittedAt: existing.firstSubmittedAt ?? existing.submittedAt ?? now,
        submittedAt: existing.submittedAt ?? now,
        stampedAt: now,
        stampedById: user.userId,
        includedInDigest: true,
      },
    });
  }

  if (action === "NEEDS_REVISION" && existing) {
    return prisma.submission.update({
      where: { id: existing.id },
      data: {
        status: "NEEDS_REVISION",
        stampId: null,
        teacherFeedback:
          teacherFeedback?.trim() || "Please revise your submission and resubmit.",
        stampedAt: null,
        stampedById: null,
        includedInDigest: true,
      },
    });
  }

  // RESET
  if (existing) {
    return prisma.submission.update({
      where: { id: existing.id },
      data: {
        ...RESET_SUBMISSION_DATA,
      },
    });
  }
  return null;
}

/** Field values for a submission returned to "Not Started" (manual reset / auto-stamp undo). */
const RESET_SUBMISSION_DATA = {
  status: "NOT_STARTED" as const,
  exempted: false,
  stampId: null,
  submissionUrl: null,
  studentNote: null,
  firstSubmittedAt: null,
  submittedAt: null,
  stampedAt: null,
  stampedById: null,
  teacherFeedback: null,
  includedInDigest: true,
};

/** The quest's card default stamp (or the section's default card), else the global default. */
async function resolveDefaultStampId(quest: {
  questCardId: string | null;
  sectionId: string;
}): Promise<string> {
  const card = quest.questCardId
    ? await prisma.questCard.findUnique({ where: { id: quest.questCardId } })
    : await prisma.questCard.findFirst({
        where: { sectionId: quest.sectionId, isDefault: true },
      });
  return getStampPreset(card?.defaultStampId ?? DEFAULT_STAMP_ID).id;
}

const EXEMPT_FEEDBACK = "Exempted (System Project track)";

/**
 * Takes back Auto Stamps (submissions with `exempted: true`) in a section, optionally only
 * for some students and/or quests. Real submissions are never touched.
 */
async function removeAutoStamps(params: {
  sectionId: string;
  studentIds?: string[];
  questIds?: string[];
}) {
  const { count } = await prisma.submission.updateMany({
    where: {
      exempted: true,
      quest: { sectionId: params.sectionId },
      ...(params.studentIds && { studentId: { in: params.studentIds } }),
      ...(params.questIds && { questId: { in: params.questIds } }),
    },
    data: RESET_SUBMISSION_DATA,
  });
  return count;
}

/** Mark / unmark students exempt. Unmarking also removes their Auto Stamps. */
export async function setStudentsExempt(rawBody: unknown, user: SessionPayload) {
  const parsed = setStudentsExemptSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw clientError(parsed.error.issues[0]?.message || "Invalid exemption payload.");
  }
  const { sectionId, studentIds, isExempt } = parsed.data;
  await assertSectionAccess(sectionId, user);

  const { count } = await prisma.enrollment.updateMany({
    where: { sectionId, studentId: { in: studentIds } },
    data: { isExempt },
  });
  const removedStamps = isExempt ? 0 : await removeAutoStamps({ sectionId, studentIds });
  return { success: true, count, isExempt, removedStamps };
}

/**
 * Auto Stamp: every exempt student gets a stamp on every exempt task. Tasks a student
 * already has stamped are skipped; pending / needs-revision / not-started ones become an
 * exempt stamp (no link required).
 */
export async function autoStampExemptStudents(sectionId: string, user: SessionPayload) {
  await assertSectionAccess(sectionId, user);

  const [enrollments, quests] = await Promise.all([
    prisma.enrollment.findMany({
      where: { sectionId, isExempt: true },
      select: { studentId: true },
    }),
    prisma.quest.findMany({
      where: { sectionId, exemptForMarked: true },
      select: { id: true, questCardId: true, sectionId: true },
    }),
  ]);
  if (enrollments.length === 0) throw clientError("No students are marked exempt yet.");
  if (quests.length === 0) throw clientError("No tasks are set as exempt yet.");

  const studentIds = enrollments.map((e) => e.studentId);
  const existing = await prisma.submission.findMany({
    where: { questId: { in: quests.map((q) => q.id) }, studentId: { in: studentIds } },
    select: { id: true, questId: true, studentId: true, status: true },
  });
  const byKey = new Map(existing.map((s) => [`${s.questId}:${s.studentId}`, s]));

  const now = new Date();
  let stamped = 0;
  let skipped = 0;
  for (const quest of quests) {
    const stampId = await resolveDefaultStampId(quest);
    const data = {
      status: "STAMPED" as const,
      exempted: true,
      stampId,
      submissionUrl: null,
      studentNote: null,
      teacherFeedback: EXEMPT_FEEDBACK,
      firstSubmittedAt: null,
      submittedAt: null,
      stampedAt: now,
      stampedById: user.userId,
      includedInDigest: true,
    };
    for (const studentId of studentIds) {
      const sub = byKey.get(`${quest.id}:${studentId}`);
      if (sub?.status === "STAMPED") {
        skipped += 1;
        continue;
      }
      if (sub) {
        await prisma.submission.update({ where: { id: sub.id }, data });
      } else {
        await prisma.submission.create({ data: { questId: quest.id, studentId, ...data } });
      }
      stamped += 1;
    }
  }
  return { success: true, stamped, skipped };
}

/**
 * Student submit / resubmit (POST /api/submissions on the student portal).
 * - firstSubmittedAt is locked on the first submission and preserved on resubmits
 *   (speed-leaderboard fairness).
 * - includedInDigest resets to false so the resubmission is picked up by the next digest.
 * - STAMPED submissions are final (409).
 * Throws errors carrying `status` (see toWorkspaceError).
 */
export async function submitStudentQuest(params: {
  studentUserId: string;
  rawBody: unknown;
  /**
   * Runs the threshold-digest check outside the request (the student route passes
   * Next's `after`), so the student never waits on SMTP/Resend. Default: run inline.
   */
  scheduleDigestCheck?: (task: () => Promise<void>) => void;
}) {
  const parsed = submitQuestSchema.safeParse(params.rawBody);
  if (!parsed.success) {
    throw Object.assign(
      new Error(parsed.error.issues[0]?.message || "Invalid submission data."),
      { status: 400 }
    );
  }

  const urlCheck = validateSubmissionUrl(parsed.data.submissionUrl);
  if (!urlCheck.valid || !urlCheck.normalizedUrl) {
    throw Object.assign(new Error(urlCheck.error || "Please enter a valid URL."), {
      status: 400,
    });
  }

  const quest = await prisma.quest.findUnique({
    where: { id: parsed.data.questId },
  });
  if (!quest) {
    throw Object.assign(new Error("Quest not found."), { status: 404 });
  }

  const enrollment = await prisma.enrollment.findUnique({
    where: {
      studentId_sectionId: {
        studentId: params.studentUserId,
        sectionId: quest.sectionId,
      },
    },
  });
  if (!enrollment) {
    throw Object.assign(
      new Error("You are not enrolled in this quest's section."),
      { status: 403 }
    );
  }

  const existing = await prisma.submission.findUnique({
    where: {
      questId_studentId: {
        questId: quest.id,
        studentId: params.studentUserId,
      },
    },
  });

  if (existing?.status === "STAMPED") {
    throw Object.assign(
      new Error(
        "This quest has already been stamped and verified by your instructor."
      ),
      { status: 409 }
    );
  }

  const now = new Date();
  const studentNote = parsed.data.studentNote?.trim() || null;
  const submission = await prisma.submission.upsert({
    where: {
      questId_studentId: {
        questId: quest.id,
        studentId: params.studentUserId,
      },
    },
    update: {
      submissionUrl: urlCheck.normalizedUrl,
      studentNote,
      status: "PENDING_REVIEW",
      firstSubmittedAt: existing?.firstSubmittedAt ?? now,
      submittedAt: now,
      includedInDigest: false,
    },
    create: {
      questId: quest.id,
      studentId: params.studentUserId,
      submissionUrl: urlCheck.normalizedUrl,
      studentNote,
      status: "PENDING_REVIEW",
      firstSubmittedAt: now,
      submittedAt: now,
      includedInDigest: false,
    },
  });

  const digestCheck = () => maybeTriggerThresholdDigest(quest.sectionId);
  if (params.scheduleDigestCheck) params.scheduleDigestCheck(digestCheck);
  else await digestCheck();

  return { urlCheck, submission };
}

export async function createOrEnrollStudent(
  rawBody: unknown,
  user: SessionPayload
) {
  const parsed = createStudentSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw Object.assign(
      new Error(parsed.error.issues[0]?.message || "Invalid student details."),
      { status: 400 }
    );
  }

  const {
    sectionId,
    studentId,
    firstName,
    middleName,
    lastName,
    courseCode,
    email,
  } = parsed.data;

  await assertSectionAccess(sectionId, user);

  const allowedDomain = await getAllowedStudentDomain();
  if (email.split("@")[1] !== allowedDomain) {
    throw clientError(`Student emails must use @${allowedDomain}.`);
  }

  const existingByEmail = await prisma.user.findUnique({ where: { email } });
  const existingByNumber = await prisma.user.findUnique({
    where: { studentId },
  });

  // An existing account is only linked when the Student ID *and* the APC email both
  // point at it. A partial match is usually a typo, and linking on it would enroll (and
  // hand roster control over) a different student.
  if (existingByEmail || existingByNumber) {
    if (existingByEmail && existingByNumber && existingByEmail.id !== existingByNumber.id) {
      throw clientError("Student ID and APC email belong to different existing accounts.", 409);
    }
    if (!existingByNumber) {
      throw clientError(
        "This APC email is already registered with a different Student ID. Check both values, or ask an administrator to correct the existing account.",
        409
      );
    }
    if (!existingByEmail) {
      throw clientError(
        "This Student ID is already registered to a different APC email. Check both values, or ask an administrator to correct the existing account.",
        409
      );
    }
  }

  let studentUser = existingByEmail;
  let created = false;
  let updated = false;
  let credential: { temporaryPassword: string; expiresAt: string } | null = null;

  if (!studentUser) {
    studentUser = await prisma.user.create({
      data: {
        studentId,
        firstName,
        middleName: middleName || null,
        lastName,
        courseCode: courseCode || null,
        email,
        passwordHash: null, // set just below by issueTemporaryPassword
        role: "STUDENT",
        mustChangePassword: true,
        isActive: true,
      },
    });
    created = true;
    credential = await issueTemporaryPassword(studentUser.id);
  } else if (studentUser.role !== "STUDENT") {
    throw Object.assign(
      new Error(`Account ${studentUser.email} already exists as ${studentUser.role}.`),
      { status: 409 }
    );
  } else {
    const nextMiddle = middleName !== undefined ? middleName || null : studentUser.middleName;
    const nextCourse = courseCode ? courseCode : studentUser.courseCode;
    const needsProfileUpdate =
      studentUser.firstName !== firstName ||
      studentUser.lastName !== lastName ||
      studentUser.middleName !== nextMiddle ||
      studentUser.courseCode !== nextCourse;

    if (needsProfileUpdate) {
      studentUser = await prisma.user.update({
        where: { id: studentUser.id },
        data: {
          firstName,
          lastName,
          middleName: nextMiddle,
          courseCode: nextCourse,
        },
      });
      updated = true;
    }
  }

  await prisma.enrollment.upsert({
    where: {
      studentId_sectionId: { studentId: studentUser.id, sectionId },
    },
    update: {},
    create: {
      studentId: studentUser.id,
      sectionId,
    },
  });

  return {
    created,
    updated,
    /** One-time random password for a newly created account (null when linking). */
    temporaryPassword: credential?.temporaryPassword ?? null,
    temporaryPasswordExpiresAt: credential?.expiresAt ?? null,
    student: {
      id: studentUser.id,
      studentId: studentUser.studentId,
      firstName: studentUser.firstName,
      middleName: studentUser.middleName,
      lastName: studentUser.lastName,
      email: studentUser.email,
      courseCode: studentUser.courseCode,
    },
  };
}

export async function bulkImportStudentsForSection(params: {
  sectionId: string;
  fileBuffer: Buffer;
  filename: string;
  user: SessionPayload;
}) {
  await assertSectionAccess(params.sectionId, params.user);
  const parsed = await parseStudentImportFile(params.fileBuffer, params.filename);

  let createdCount = 0;
  let enrolledExistingCount = 0;
  let updatedCount = 0;
  // Rows the parser already rejected (missing fields, bad email, duplicates) count as skipped too.
  let skippedCount = parsed.errors.length;
  const rowErrors = [...parsed.errors];
  const importedStudentIds: string[] = [];
  /** Temporary passwords for accounts this import created (shown once to the teacher). */
  const credentials: {
    rowNumber: number;
    email: string;
    lastName: string;
    firstName: string;
    temporaryPassword: string;
    expiresAt: string;
  }[] = [];

  for (const row of parsed.rows) {
    try {
      const res = await createOrEnrollStudent(
        {
          sectionId: params.sectionId,
          studentId: row.studentId,
          firstName: row.firstName,
          middleName: row.middleName,
          lastName: row.lastName,
          courseCode: row.courseCode,
          email: row.email,
        },
        params.user
      );
      if (res.student?.id && !importedStudentIds.includes(res.student.id)) {
        importedStudentIds.push(res.student.id);
      }
      if (res.created && res.temporaryPassword) {
        createdCount += 1;
        credentials.push({
          rowNumber: row.rowNumber,
          email: res.student.email,
          lastName: res.student.lastName,
          firstName: res.student.firstName,
          temporaryPassword: res.temporaryPassword,
          expiresAt: res.temporaryPasswordExpiresAt!,
        });
      } else {
        enrolledExistingCount += 1;
        if (res.updated) updatedCount += 1;
      }
    } catch (err) {
      skippedCount += 1;
      rowErrors.push({
        rowNumber: row.rowNumber,
        message: `${row.email}: ${toWorkspaceError(err).message}`,
      });
    }
  }

  return {
    totalParsed: parsed.rows.length + parsed.errors.length,
    createdCount,
    enrolledExistingCount,
    updatedCount,
    skippedCount,
    errors: rowErrors.sort((a, b) => a.rowNumber - b.rowNumber),
    credentials,
    importedStudentIds,
  };
}

/** Teacher/admin "reset password": issues a random temporary password (shown once). */
export async function resetManagedUserPassword(params: {
  targetUserId: string;
  actor: SessionPayload;
  sectionId?: string;
}) {
  const target = await prisma.user.findUnique({
    where: { id: params.targetUserId },
  });
  if (!target) {
    throw Object.assign(new Error("User not found."), { status: 404 });
  }

  if ((params.actor.role as RoleValue) !== "ADMIN") {
    if (target.role !== "STUDENT") {
      throw clientError("Teachers can only reset passwords for student accounts.", 403);
    }
    const scope = await getStudentScopeForTeacher(target.id, params.actor);
    if (!scope.inMySection) {
      throw clientError("Student is not enrolled in one of your sections.", 403);
    }
    if (scope.shared) {
      throw clientError(
        "This student is also enrolled in another section, so only an administrator can reset their password.",
        403
      );
    }
  }

  const issued = await issueTemporaryPassword(target.id);
  return { ok: true, email: target.email, ...issued };
}

export async function removeStudentFromSection(params: {
  sectionId: string;
  studentId: string;
  user: SessionPayload;
}) {
  await assertSectionAccess(params.sectionId, params.user);
  await prisma.enrollment.deleteMany({
    where: { sectionId: params.sectionId, studentId: params.studentId },
  });
  return { removed: true };
}

export async function deleteManagedSection(
  sectionId: string,
  user: SessionPayload
) {
  await assertSectionAccess(sectionId, user);
  await prisma.section.delete({ where: { id: sectionId } });
  return { deleted: true };
}

export async function updateManagedStudent(params: {
  studentUserId: string;
  rawBody: unknown;
  actor: SessionPayload;
}) {
  const parsed = updateStudentSchema.safeParse(params.rawBody);
  if (!parsed.success) {
    throw Object.assign(
      new Error(parsed.error.issues[0]?.message || "Invalid student update payload."),
      { status: 400 }
    );
  }

  const target = await prisma.user.findUnique({
    where: { id: params.studentUserId },
  });
  if (!target) {
    throw Object.assign(new Error("Student account not found."), { status: 404 });
  }

  if ((params.actor.role as RoleValue) !== "ADMIN") {
    if (target.role !== "STUDENT") {
      throw clientError("Teachers can only edit student accounts.", 403);
    }
    const scope = await getStudentScopeForTeacher(target.id, params.actor);
    if (!scope.inMySection) {
      throw clientError("Student is not enrolled in one of your sections.", 403);
    }
    const changesIdentity =
      (parsed.data.email !== undefined && parsed.data.email !== target.email) ||
      (parsed.data.studentId !== undefined &&
        (parsed.data.studentId || null) !== target.studentId);
    if (scope.shared && changesIdentity) {
      throw clientError(
        "This student is also enrolled in another section, so only an administrator can change their APC email or Student ID.",
        403
      );
    }
    if (parsed.data.email !== undefined && parsed.data.email !== target.email) {
      const allowedDomain = await getAllowedStudentDomain();
      if (parsed.data.email.split("@")[1] !== allowedDomain) {
        throw clientError(`Student emails must use @${allowedDomain}.`);
      }
    }
  }

  if (parsed.data.email && parsed.data.email !== target.email) {
    const emailConflict = await prisma.user.findUnique({
      where: { email: parsed.data.email },
    });
    if (emailConflict && emailConflict.id !== target.id) {
      throw Object.assign(
        new Error(`Email ${parsed.data.email} is already in use by another account.`),
        { status: 409 }
      );
    }
  }

  if (
    parsed.data.studentId !== undefined &&
    parsed.data.studentId &&
    parsed.data.studentId !== target.studentId
  ) {
    const idConflict = await prisma.user.findUnique({
      where: { studentId: parsed.data.studentId },
    });
    if (idConflict && idConflict.id !== target.id) {
      throw Object.assign(
        new Error(
          `Student ID ${parsed.data.studentId} is already assigned to another student.`
        ),
        { status: 409 }
      );
    }
  }

  const updated = await prisma.user.update({
    where: { id: target.id },
    data: {
      ...(parsed.data.studentId !== undefined && {
        studentId: parsed.data.studentId || null,
      }),
      ...(parsed.data.firstName !== undefined && {
        firstName: parsed.data.firstName,
      }),
      ...(parsed.data.middleName !== undefined && {
        middleName: parsed.data.middleName || null,
      }),
      ...(parsed.data.lastName !== undefined && {
        lastName: parsed.data.lastName,
      }),
      ...(parsed.data.courseCode !== undefined && {
        courseCode: parsed.data.courseCode || null,
      }),
      ...(parsed.data.email !== undefined && { email: parsed.data.email }),
    },
    select: {
      id: true,
      studentId: true,
      firstName: true,
      middleName: true,
      lastName: true,
      courseCode: true,
      email: true,
    },
  });

  return { student: updated };
}

export async function updateEnrollmentTrack(params: {
  sectionId: string;
  studentIds: string[];
  finalsTrack: "UNDECIDED" | "SYSTEM" | "OPENLEARNING_MODULE";
  assignedModuleTitle?: string | null;
  assignedModuleUrl?: string | null;
  user: SessionPayload;
}) {
  await assertSectionAccess(params.sectionId, params.user);

  const title =
    params.finalsTrack === "OPENLEARNING_MODULE"
      ? params.assignedModuleTitle?.trim() || null
      : null;
  let url =
    params.finalsTrack === "OPENLEARNING_MODULE"
      ? params.assignedModuleUrl?.trim() || null
      : null;
  if (url) {
    const check = validateSubmissionUrl(url);
    if (!check.valid || !check.normalizedUrl) {
      throw clientError(check.error || "Enter a valid module link (https://...).");
    }
    url = check.normalizedUrl;
  }

  const { count } = await prisma.enrollment.updateMany({
    where: {
      sectionId: params.sectionId,
      studentId: { in: params.studentIds },
    },
    data: {
      finalsTrack: params.finalsTrack,
      assignedModuleTitle: title,
      assignedModuleUrl: url,
    },
  });

  return {
    success: true,
    count,
    finalsTrack: params.finalsTrack,
    assignedModuleTitle: title,
    assignedModuleUrl: url,
  };
}

/**
 * Student picks their Finals track (POST /api/finals-track on the student portal).
 * Only `finalsTrack` changes: a module the teacher assigned stays on the enrollment,
 * so switching SYSTEM -> back to the module track doesn't lose it.
 */
export async function chooseStudentFinalsTrack(params: {
  studentUserId: string;
  sectionId: string;
  finalsTrack: "SYSTEM" | "OPENLEARNING_MODULE";
}) {
  const enrollment = await prisma.enrollment.findUnique({
    where: {
      studentId_sectionId: { studentId: params.studentUserId, sectionId: params.sectionId },
    },
  });
  if (!enrollment) throw clientError("You are not enrolled in this section.", 404);

  const updated = await prisma.enrollment.update({
    where: { id: enrollment.id },
    data: { finalsTrack: params.finalsTrack },
  });
  return {
    track: updated.finalsTrack,
    assignedModuleTitle: updated.assignedModuleTitle,
    assignedModuleUrl: updated.assignedModuleUrl,
  };
}

export async function exportSectionTrackerFile(params: {
  sectionId: string;
  format: "xlsx" | "csv";
  user: SessionPayload;
}) {
  const workspace = await getSectionWorkspaceData(params.sectionId, params.user);

  if (params.format === "csv") {
    const csv = generateTrackerCsv({
      quests: workspace.quests,
      students: workspace.students,
      submissions: workspace.submissions,
    });
    return {
      contentType: "text/csv; charset=utf-8",
      filename: `${workspace.section.code}_Task_Tracker.csv`,
      data: Buffer.from(csv, "utf-8"),
    };
  }

  const buffer = await generateTrackerWorkbook({
    sectionCode: workspace.section.code,
    sectionName: workspace.section.name,
    term: workspace.section.term,
    quests: workspace.quests,
    students: workspace.students,
    submissions: workspace.submissions,
  });

  return {
    contentType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    filename: `${workspace.section.code}_Task_Tracker.xlsx`,
    data: buffer,
  };
}

/** Full HTML of one sent/preview digest, for the teacher's "View email" modal. */
export async function getDigestLogPreview(
  sectionId: string,
  logId: string,
  user: SessionPayload
) {
  await assertSectionAccess(sectionId, user);
  const log = await prisma.emailDigestLog.findUnique({ where: { id: logId } });
  if (!log || log.sectionId !== sectionId) {
    throw Object.assign(new Error("Digest log not found."), { status: 404 });
  }
  return { id: log.id, subject: log.subject, html: log.htmlPreview };
}

export async function triggerManualSectionDigest(
  sectionId: string,
  user: SessionPayload
) {
  await assertSectionAccess(sectionId, user);
  return sendSectionDigest(sectionId, "MANUAL");
}

/**
 * Sends an individual student progress reminder email via Brevo.
 * Scoped to teachers managing the section or admins.
 */
export async function notifyStudentProgress(
  actor: SessionPayload,
  input: NotifyStudentInput
) {
  if (actor.role !== "TEACHER" && actor.role !== "ADMIN") {
    throw clientError("Forbidden: Only teachers and admins can notify students.", 403);
  }

  const section = await assertSectionAccess(input.sectionId, actor);

  const enrollment = await prisma.enrollment.findUnique({
    where: {
      studentId_sectionId: {
        studentId: input.studentId,
        sectionId: input.sectionId,
      },
    },
    include: {
      student: {
        select: {
          id: true,
          studentId: true,
          firstName: true,
          middleName: true,
          lastName: true,
          email: true,
        },
      },
    },
  });

  if (!enrollment) {
    throw clientError("Student is not enrolled in this section.", 404);
  }

  const student = enrollment.student;
  if (!student.email || !student.email.trim()) {
    throw clientError("Student does not have an email address on file.", 400);
  }

  const [quests, submissions] = await Promise.all([
    prisma.quest.findMany({
      where: { sectionId: input.sectionId },
      orderBy: { taskNumber: "asc" },
    }),
    prisma.submission.findMany({
      where: {
        studentId: input.studentId,
        quest: { sectionId: input.sectionId },
      },
      select: {
        id: true,
        questId: true,
        status: true,
        teacherFeedback: true,
      },
    }),
  ]);

  const subMap = new Map(submissions.map((s) => [s.questId, s]));
  const questItems = quests.map((q) => {
    const sub = subMap.get(q.id);
    return {
      id: q.id,
      taskNumber: q.taskNumber,
      title: q.title,
      category: q.category,
      deadline: q.deadline,
      submissionStatus: (sub?.status as SubmissionStatusValue) || "NOT_STARTED",
      teacherFeedback: sub?.teacherFeedback || null,
    };
  });

  // A co-teacher sending a reminder signs it with their own name, not the primary's.
  const actorIsCoTeacher =
    actor.role !== "ADMIN" && section.teacherId !== actor.userId;
  const teacherName = section.teacher && !actorIsCoTeacher
    ? `${section.teacher.firstName} ${section.teacher.lastName}`
    : actor.role === "ADMIN"
    ? `${actor.firstName} ${actor.lastName} (Administrator)`
    : `${actor.firstName} ${actor.lastName}`;

  const completedCount = questItems.filter((q) => q.submissionStatus === "STAMPED").length;
  const totalQuests = questItems.length;
  const completionPercentage =
    totalQuests > 0 ? Math.round((completedCount / totalQuests) * 100) : 0;

  const result = await sendStudentReminderEmail({
    student: {
      id: student.id,
      firstName: student.firstName,
      middleName: student.middleName,
      lastName: student.lastName,
      email: student.email,
      studentId: student.studentId,
    },
    section: {
      id: section.id,
      code: section.code,
      name: section.name,
      term: section.term,
    },
    teacherName,
    teacherEmail: actorIsCoTeacher ? actor.email : section.teacher?.email ?? actor.email,
    customNote: input.customNote,
    quests: questItems,
  });

  if (!result.ok) {
    console.error("[RizLife Brevo] Failed to send reminder email:", {
      studentId: student.id,
      email: student.email,
      sectionCode: section.code,
      error: result.error,
    });
    throw clientError(result.error || "Failed to send reminder email via Brevo.", result.statusCode || 502);
  }

  console.info("[RizLife Brevo] Reminder email sent successfully:", {
    studentId: student.id,
    email: student.email,
    sectionCode: section.code,
    messageId: result.messageId,
    completionPercentage,
  });

  return {
    ok: true,
    messageId: result.messageId,
    recipientEmail: student.email,
    recipientName: `${student.firstName} ${student.lastName}`,
    progress: {
      completedCount,
      totalQuests,
      completionPercentage,
    },
    message: `Reminder email successfully sent to ${student.email} (${completionPercentage}% completed).`,
  };
}

export interface TempPasswordDispatchRowResult {
  studentId: string;
  email: string;
  firstName: string;
  lastName: string;
  status: "SENT" | "SKIPPED" | "FAILED";
  sentAt?: string | null;
  messageId?: string | null;
  error?: string;
}

/**
 * Generates fresh cryptographically secure temporary passwords and dispatches
 * onboarding emails via Brevo in concurrent batches for selected students in a section.
 *
 * - Protects against accidental duplicate sends via `User.tempPasswordSentAt` unless `forceResend: true`.
 * - Handles per-row validation or Brevo failures gracefully without aborting the batch.
 */
export async function sendTemporaryPasswordEmailsForSection(params: {
  sectionId: string;
  studentIds: string[];
  forceResend?: boolean;
  actor: SessionPayload;
}) {
  const section = await assertSectionAccess(params.sectionId, params.actor);
  const uniqueIds = Array.from(new Set(params.studentIds.map((id) => id.trim()).filter(Boolean)));
  if (uniqueIds.length === 0) {
    throw clientError("Select at least one student to email.", 400);
  }

  const enrollments = await prisma.enrollment.findMany({
    where: {
      sectionId: params.sectionId,
      studentId: { in: uniqueIds },
    },
    include: {
      student: {
        select: {
          id: true,
          studentId: true,
          firstName: true,
          middleName: true,
          lastName: true,
          email: true,
          role: true,
          mustChangePassword: true,
          tempPasswordSentAt: true,
          isActive: true,
        },
      },
    },
  });

  const byId = new Map(enrollments.map((e) => [e.student.id, e.student]));
  const teacherName = `${params.actor.firstName} ${params.actor.lastName}`.trim() || "Your Instructor";
  const isAdmin = (params.actor.role as RoleValue) === "ADMIN";
  const results: TempPasswordDispatchRowResult[] = [];
  const BATCH_SIZE = 5;

  async function processOne(targetId: string): Promise<TempPasswordDispatchRowResult> {
    const st = byId.get(targetId);
    if (!st) {
      return {
        studentId: targetId,
        email: "",
        firstName: "",
        lastName: "",
        status: "FAILED",
        error: "Student is not enrolled in this section.",
      };
    }

    if (!st.firstName?.trim()) {
      return {
        studentId: st.id,
        email: st.email,
        firstName: st.firstName || "",
        lastName: st.lastName || "",
        status: "FAILED",
        error: "Missing student First Name.",
      };
    }

    if (!st.email?.trim() || !st.email.includes("@")) {
      return {
        studentId: st.id,
        email: st.email || "",
        firstName: st.firstName,
        lastName: st.lastName,
        status: "FAILED",
        error: "Invalid APC Email address.",
      };
    }

    if (!params.forceResend && st.tempPasswordSentAt) {
      return {
        studentId: st.id,
        email: st.email,
        firstName: st.firstName,
        lastName: st.lastName,
        status: "SKIPPED",
        sentAt: st.tempPasswordSentAt.toISOString(),
        error: "Temporary password already emailed. Use Resend to issue a new one.",
      };
    }

    if (!isAdmin) {
      const scope = await getStudentScopeForTeacher(st.id, params.actor);
      if (scope.shared) {
        return {
          studentId: st.id,
          email: st.email,
          firstName: st.firstName,
          lastName: st.lastName,
          status: "FAILED",
          error: "Student is enrolled in multiple sections; an admin must reset their password.",
        };
      }
    }

    try {
      const issued = await issueTemporaryPassword(st.id);
      const dispatch = await sendTemporaryPasswordEmail({
        student: {
          id: st.id,
          firstName: st.firstName,
          middleName: st.middleName,
          lastName: st.lastName,
          email: st.email,
          studentId: st.studentId,
        },
        section: {
          id: section.id,
          code: section.code,
          name: section.name,
          term: section.term,
        },
        teacherName,
        temporaryPassword: issued.temporaryPassword,
        expiresAtIso: issued.expiresAt,
      });

      if (!dispatch.ok) {
        return {
          studentId: st.id,
          email: st.email,
          firstName: st.firstName,
          lastName: st.lastName,
          status: "FAILED",
          error: dispatch.error || "Brevo email dispatch failed.",
        };
      }

      const sentAt = new Date();
      await prisma.user.update({
        where: { id: st.id },
        data: { tempPasswordSentAt: sentAt },
      });

      return {
        studentId: st.id,
        email: st.email,
        firstName: st.firstName,
        lastName: st.lastName,
        status: "SENT",
        sentAt: sentAt.toISOString(),
        messageId: dispatch.messageId ?? null,
      };
    } catch (err) {
      return {
        studentId: st.id,
        email: st.email,
        firstName: st.firstName,
        lastName: st.lastName,
        status: "FAILED",
        error: toWorkspaceError(err).message,
      };
    }
  }

  for (let i = 0; i < uniqueIds.length; i += BATCH_SIZE) {
    const chunk = uniqueIds.slice(i, i + BATCH_SIZE);
    const batchResults = await Promise.all(chunk.map(processOne));
    results.push(...batchResults);
  }

  const sentCount = results.filter((r) => r.status === "SENT").length;
  const skippedCount = results.filter((r) => r.status === "SKIPPED").length;
  const failedCount = results.filter((r) => r.status === "FAILED").length;

  return {
    ok: failedCount === 0,
    total: results.length,
    sentCount,
    skippedCount,
    failedCount,
    results,
  };
}

