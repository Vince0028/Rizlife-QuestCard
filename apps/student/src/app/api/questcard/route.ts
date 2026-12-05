import { NextRequest, NextResponse } from "next/server";
import { requirePasswordChanged } from "@rizlife/shared/portal-auth";
import { prisma, refreshDatabaseSnapshot } from "@rizlife/shared/db";
import {
  computeLeaderboard,
  toStudentLeaderboardEntry,
} from "@rizlife/shared/leaderboard";
import { ensureDefaultQuestCardForSection } from "@rizlife/shared/workspace-service";
import { getCardThemePreset } from "@rizlife/shared/quest-card-presets";
import type {
  StudentLeaderboardEntry,
  SubmissionStatusValue,
} from "@rizlife/shared/types";
import { getStudentSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const session = await getStudentSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const passwordGate = requirePasswordChanged(session);
  if (passwordGate) return passwordGate;

  if (req.nextUrl.searchParams.get("fresh") === "1") {
    await refreshDatabaseSnapshot();
  }

  const enrollments = await prisma.enrollment.findMany({
    where: { studentId: session.userId },
    include: {
      section: {
        include: {
          teacher: {
            select: { firstName: true, lastName: true, email: true },
          },
        },
      },
    },
    orderBy: { enrolledAt: "desc" },
  });

  const sections = enrollments.map((e) => ({
    id: e.section.id,
    code: e.section.code,
    name: e.section.name,
    term: e.section.term,
    leaderboardVisible: e.section.leaderboardVisible,
    teacherName: e.section.teacher
      ? `${e.section.teacher.firstName} ${e.section.teacher.lastName}`
      : "To Be Assigned",
    teacherEmail: e.section.teacher?.email ?? "",
  }));

  if (sections.length === 0) {
    return NextResponse.json({
      student: session,
      sections: [],
      activeSection: null,
      quests: [],
      submissions: [],
      leaderboard: { visible: false, entries: [] },
    });
  }

  const requestedSectionId = req.nextUrl.searchParams.get("sectionId");
  const activeEnrollment =
    enrollments.find((e) => e.section.id === requestedSectionId) ??
    enrollments[0];
  const activeSection = sections.find((s) => s.id === activeEnrollment.section.id) ?? sections[0];

  const [questCards, quests, mySubmissions, myCustomizations, leaderboardData] =
    await Promise.all([
      ensureDefaultQuestCardForSection(activeSection.id),
      prisma.quest.findMany({
        where: { sectionId: activeSection.id },
        orderBy: { taskNumber: "asc" },
      }),
      prisma.submission.findMany({
        where: {
          studentId: session.userId,
          quest: { sectionId: activeSection.id },
        },
        include: {
          stampedBy: {
            select: { firstName: true, lastName: true },
          },
        },
      }),
      prisma.studentQuestCardCustomization.findMany({
        where: { studentId: session.userId },
      }),
      activeSection.leaderboardVisible
        ? Promise.all([
            prisma.enrollment.findMany({
              where: { sectionId: activeSection.id },
              include: {
                student: {
                  select: {
                    id: true,
                    studentId: true,
                    firstName: true,
                    middleName: true,
                    lastName: true,
                    courseCode: true,
                  },
                },
              },
            }),
            prisma.submission.findMany({
              where: { quest: { sectionId: activeSection.id } },
              select: {
                studentId: true,
                questId: true,
                status: true,
                firstSubmittedAt: true,
                submittedAt: true,
                stampedAt: true,
                exempted: true,
              },
            }),
          ])
        : Promise.resolve(null),
    ]);

  const requestedCardId = req.nextUrl.searchParams.get("questCardId");
  const activeQuestCard =
    questCards.find((c) => c.id === requestedCardId) ??
    questCards.find((c) => c.isDefault) ??
    questCards[0];

  const customizationByCardId = new Map(
    myCustomizations.map((c) => [c.questCardId, c])
  );

  const savedCustom = activeQuestCard
    ? customizationByCardId.get(activeQuestCard.id)
    : undefined;
  const fallbackTheme = getCardThemePreset(activeQuestCard?.themePreset);
  const cardCustomization = savedCustom
    ? {
        themePreset: savedCustom.themePreset,
        outerBgColor: savedCustom.outerBgColor,
        surfaceBgColor: savedCustom.surfaceBgColor,
        accentColor: savedCustom.accentColor,
        borderStyle: savedCustom.borderStyle,
        bannerStyle: savedCustom.bannerStyle,
        showWatermark: savedCustom.showWatermark,
      }
    : {
        themePreset: fallbackTheme.themePreset,
        outerBgColor: fallbackTheme.outerBgColor,
        surfaceBgColor: fallbackTheme.surfaceBgColor,
        accentColor: fallbackTheme.accentColor,
        borderStyle: fallbackTheme.borderStyle,
        bannerStyle: fallbackTheme.bannerStyle,
        showWatermark: fallbackTheme.showWatermark,
      };

  let leaderboardEntries: StudentLeaderboardEntry[] = [];
  if (leaderboardData) {
    const [sectionEnrollments, allSubs] = leaderboardData;
    // Classmates' student numbers, middle names and internal ranking data stay server-side.
    leaderboardEntries = computeLeaderboard(
      sectionEnrollments.map((e) => e.student),
      allSubs.map((s) => ({
        ...s,
        status: s.status as SubmissionStatusValue,
      })),
      quests.length
    ).map(toStudentLeaderboardEntry);
  }

  return NextResponse.json({
    student: session,
    sections,
    activeSection,
    finalsTrack: {
      track: activeEnrollment.finalsTrack,
      assignedModuleTitle: activeEnrollment.assignedModuleTitle,
      assignedModuleUrl: activeEnrollment.assignedModuleUrl,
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
    })),
    activeQuestCard: activeQuestCard
      ? {
          id: activeQuestCard.id,
          sectionId: activeQuestCard.sectionId,
          title: activeQuestCard.title,
          subtitle: activeQuestCard.subtitle,
          description: activeQuestCard.description,
          defaultStampId: activeQuestCard.defaultStampId,
          themePreset: activeQuestCard.themePreset,
          isDefault: activeQuestCard.isDefault,
        }
      : null,
    cardCustomization,
    quests: quests.map((q) => ({
      id: q.id,
      questCardId: q.questCardId ?? null,
      taskNumber: q.taskNumber,
      title: q.title,
      description: q.description,
      category: q.category,
      openlearningUrl: q.openlearningUrl,
      startDate: q.startDate ? q.startDate.toISOString() : null,
      deadline: q.deadline ? q.deadline.toISOString() : null,
    })),
    submissions: mySubmissions.map((s) => ({
      id: s.id,
      questId: s.questId,
      submissionUrl: s.submissionUrl,
      studentNote: s.studentNote,
      status: s.status,
      stampId: s.stampId ?? null,
      stampedByName: s.stampedBy
        ? `${s.stampedBy.firstName} ${s.stampedBy.lastName}`
        : null,
      teacherFeedback: s.teacherFeedback,
      submittedAt: s.submittedAt ? s.submittedAt.toISOString() : null,
      stampedAt: s.stampedAt ? s.stampedAt.toISOString() : null,
      exempted: s.exempted ?? false,
    })),
    leaderboard: {
      visible: activeSection.leaderboardVisible,
      entries: leaderboardEntries,
    },
  });
}
