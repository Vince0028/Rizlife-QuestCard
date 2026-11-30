// Must stay first: points the DB client at a throwaway local JSON file.
import { cleanupTestDb } from "./test-env";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { runSubmissionLifecycleChecks } from "./submission-lifecycle";
import { runMicrosoftSsoChecks } from "./sso-callback";
import { runDeadlineStateChecks } from "./deadline-states";
import { runAdapterLazyColumnChecks } from "./adapter-lazy-columns";
import { runRouteAuthChecks } from "./route-auth";
import { runHardeningChecks } from "./hardening";
import { runTimezoneAndPrivacyChecks } from "./timezone-privacy";
import { runSessionRevocationChecks } from "./session-revocation";
import { runAuthHardeningChecks } from "./auth-hardening";
import { signSessionToken, verifySessionToken } from "../auth";
import { hashPassword, verifyPassword } from "../password";
import {
  createSectionSchema,
  notifyStudentSchema,
  validateSubmissionUrl,
} from "../validation";
import {
  formatStudentDisplayName,
  formatStudentFormalName,
  sendStudentReminderEmail,
} from "../brevo";
import { computeLeaderboard } from "../leaderboard";
import { buildDigestEmailHtml } from "../digest";
import {
  generateStudentImportCsvTemplate,
  generateStudentImportWorkbookTemplate,
  generateTrackerCsv,
  generateTrackerWorkbook,
  parseStudentImportFile,
  parseStudentImportWorkbook,
} from "../excel";
import { CARD_THEME_PRESETS, DEFAULT_STAMPS } from "../quest-card-presets";
import {
  createManagedQuestCard,
  deleteManagedQuestCard,
  ensureDefaultQuestCardForSection,
  resetStudentQuestCardCustomization,
  saveStudentQuestCardCustomization,
} from "../workspace-service";
import { prisma } from "../db";

async function run() {
  console.log("Running RizLife QuestCard core verification suite...");

  // 1. JWT Session Sign & Verify (portal-isolated)
  const token = await signSessionToken({
    userId: "u_1",
    email: "jdelacruz@student.apc.edu.ph",
    role: "STUDENT",
    firstName: "Juan",
    lastName: "Dela Cruz",
    studentId: "2099-000001",
    courseCode: "BSIT",
    mustChangePassword: false,
    portal: "student",
  });
  const verifiedStudent = await verifySessionToken(token, "student");
  assert.ok(verifiedStudent, "Student token should verify for student portal");
  assert.equal(verifiedStudent?.userId, "u_1");
  const rejectedTeacher = await verifySessionToken(token, "teacher");
  assert.equal(
    rejectedTeacher,
    null,
    "Student token must be rejected on teacher portal"
  );

  // 2. Password Hashing
  const hashed = await hashPassword("Student@2026");
  assert.equal(await verifyPassword("Student@2026", hashed), true);
  assert.equal(await verifyPassword("WrongPassword", hashed), false);

  // 3. OpenLearning URL validation
  const olCheck = validateSubmissionUrl(
    "https://www.openlearning.com/apc/courses/rizlife/task-1/post-123"
  );
  assert.equal(olCheck.valid, true);
  assert.equal(olCheck.isOpenLearningUrl, true);
  assert.equal(olCheck.sourceLabel, "OpenLearning Permalink");

  const extCheck = validateSubmissionUrl("https://www.canva.com/design/abc/view");
  assert.equal(extCheck.valid, true);
  assert.equal(extCheck.isOpenLearningUrl, false);
  assert.ok(extCheck.hint);

  const badCheck = validateSubmissionUrl("not-a-url");
  assert.equal(badCheck.valid, false);

  // 4. Speed Leaderboard Ranking & Tie-Breaker
  const lb = computeLeaderboard(
    [
      {
        id: "s_late",
        studentId: "2099-000002",
        firstName: "Patricia",
        lastName: "Tan",
        courseCode: "BSIT-MI",
      },
      {
        id: "s_fast",
        studentId: "2099-000001",
        firstName: "Gabriel",
        lastName: "Alcantara",
        courseCode: "BSIT",
      },
      {
        id: "s_zero",
        studentId: "2099-000003",
        firstName: "Marco",
        lastName: "Zero",
        courseCode: "BSCS",
      },
    ],
    [
      {
        studentId: "s_fast",
        questId: "q1",
        status: "STAMPED",
        firstSubmittedAt: "2026-11-10T08:00:00.000Z",
        submittedAt: "2026-11-10T08:00:00.000Z",
        stampedAt: "2026-11-10T09:00:00.000Z",
      },
      {
        studentId: "s_late",
        questId: "q1",
        status: "STAMPED",
        firstSubmittedAt: "2026-11-12T10:00:00.000Z",
        submittedAt: "2026-11-12T10:00:00.000Z",
        stampedAt: "2026-11-12T11:00:00.000Z",
      },
    ],
    12
  );
  assert.equal(lb[0].studentId, "s_fast", "Earlier 1-stamp student ranks #1");
  assert.equal(lb[0].rank, 1);
  assert.equal(lb[1].studentId, "s_late");
  assert.equal(lb[1].rank, 2);
  assert.equal(lb[2].studentId, "s_zero");
  assert.equal(lb[2].stampedCount, 0);

  // 5. Digest Email HTML Rendering
  const email = buildDigestEmailHtml({
    sectionId: "sec_1",
    sectionCode: "IT241",
    sectionName: "Life and Works of Rizal",
    term: "Term 2 AY 2026-2027",
    teacherName: "Prof. Elena Mendoza",
    groups: [
      {
        questId: "q1",
        taskNumber: 1,
        title: "Revisiting the Law",
        count: 20,
        students: [
          {
            submissionId: "sub_1",
            studentName: "Dela Cruz, Juan",
            studentNumber: "2099-000001",
            submittedAt: new Date().toISOString(),
            submissionUrl: "https://www.openlearning.com/apc/1",
          },
        ],
      },
    ],
    totalSubmissions: 20,
    uniqueStudents: 20,
    teacherPortalUrl: "https://teacher.rizlife.vercel.app",
  });
  assert.ok(email.subject.includes("20 Students Have Submitted"));
  assert.ok(email.html.includes("Revisiting the Law"));
  assert.ok(email.html.includes("sec_1"));

  // 6. Admin section-first validation (teacherId optional/null)
  const unassignedSec = createSectionSchema.safeParse({
    code: "IT243",
    name: "Life and Works of Rizal (BSCS)",
    term: "Term 2 AY 2026-2027",
    teacherId: null,
  });
  assert.equal(
    unassignedSec.success,
    true,
    "Admin should be able to create a section before assigning a teacher"
  );

  // 7. ExcelJS Tracker Export (including Timestamps Log) + CSV Template Round-Trip
  const wbBuffer = await generateTrackerWorkbook({
    sectionCode: "IT241",
    sectionName: "Life and Works of Rizal",
    term: "Term 2 AY 2026-2027",
    quests: [
      {
        id: "q1",
        taskNumber: 1,
        title: "Revisiting the Law",
        category: "SELF_PACED",
        openlearningUrl: null,
        startDate: null,
        deadline: null,
      },
    ],
    students: [
      {
        id: "s1",
        studentId: "2099-000001",
        firstName: "Juan",
        middleName: "M.",
        lastName: "Dela Cruz",
        courseCode: "BSIT",
        email: "jdelacruz@student.apc.edu.ph",
      },
    ],
    submissions: [
      {
        questId: "q1",
        studentId: "s1",
        status: "STAMPED",
        submissionUrl: "https://www.openlearning.com/apc/post/1",
        firstSubmittedAt: new Date("2026-11-18T09:00:00.000Z"),
        submittedAt: new Date("2026-11-18T09:00:00.000Z"),
        stampedAt: new Date("2026-11-18T10:30:00.000Z"),
      },
    ],
  });
  assert.ok(wbBuffer.byteLength > 2000, "XLSX buffer should be generated");
  const loadedWb = new ExcelJS.Workbook();
  await loadedWb.xlsx.load(wbBuffer as unknown as ArrayBuffer);
  assert.equal(loadedWb.worksheets.length, 3);
  assert.equal(loadedWb.worksheets[2].name, "Timestamps Log");

  const csvOut = generateTrackerCsv({
    quests: [
      {
        id: "q1",
        taskNumber: 1,
        title: "Revisiting the Law",
        category: "SELF_PACED",
        openlearningUrl: null,
        startDate: null,
        deadline: null,
      },
    ],
    students: [
      {
        id: "s1",
        studentId: "2099-000001",
        firstName: "Juan",
        middleName: "M.",
        lastName: "Dela Cruz",
        courseCode: "BSIT",
        email: "jdelacruz@student.apc.edu.ph",
      },
    ],
    submissions: [],
  });
  assert.ok(csvOut.includes("2099-000001"));

  const template = generateStudentImportCsvTemplate();
  const parsedImport = await parseStudentImportFile(
    Buffer.from(template, "utf-8"),
    "template.csv"
  );
  assert.equal(parsedImport.errors.length, 0);
  assert.equal(parsedImport.rows.length, 2);
  assert.equal(parsedImport.rows[0].studentId, "2099-000001");
  assert.equal(parsedImport.rows[0].lastName, "Dela Cruz");
  assert.equal(parsedImport.rows[0].firstName, "Juan Miguel");
  assert.equal(parsedImport.rows[0].middleName, "Reyes");

  const xlsxTemplateBuf = await generateStudentImportWorkbookTemplate();
  assert.ok(xlsxTemplateBuf.byteLength > 1000, "XLSX template buffer should be generated");
  const parsedXlsx = await parseStudentImportWorkbook(xlsxTemplateBuf);
  assert.equal(parsedXlsx.errors.length, 0);
  assert.equal(parsedXlsx.rows.length, 2);
  assert.equal(parsedXlsx.rows[0].lastName, "Dela Cruz");
  assert.equal(parsedXlsx.rows[0].firstName, "Juan Miguel");
  assert.equal(parsedXlsx.rows[0].middleName, "Reyes");
  assert.equal(parsedXlsx.rows[0].studentId, "2099-000001");
  assert.equal(parsedXlsx.rows[0].courseCode, "BSIT");
  assert.equal(parsedXlsx.rows[0].email, "jdelacruz@student.apc.edu.ph");

  // 8. Submission lifecycle (resubmit after revision, stamped lock) + threshold digest
  await runSubmissionLifecycleChecks();

  // 9. Microsoft Entra ID SSO callback: state/PKCE, tenant, APC domain, linking, portal roles
  await runMicrosoftSsoChecks();

  // 10. Quest deadline states (Overdue / Due today / Due soon) in Asia/Manila days
  runDeadlineStateChecks();

  // 11. HTTP layer: workspace route authorization (401/403/2xx) + portal middleware
  await runRouteAuthChecks();

  // 12. Edge-case guards: admin routes, settings/cron, finals track, quest validation, errors
  await runHardeningChecks();

  // 13. Asia/Manila timestamps on UTC hosts + student-safe leaderboard rows
  await runTimezoneAndPrivacyChecks();

  // 14. Session revocation (H3) + fail-closed cron authorization (M1)
  await runSessionRevocationChecks();

  // 15. Login enumeration/lockout/throttle, temp passwords, policy, API gate, rotation
  await runAuthHardeningChecks();

  // 16. 10 Default Stamps, 1 Default Quest Card + Multi-Card Creation, and Student Card Customization
  {
    assert.equal(DEFAULT_STAMPS.length, 10, "Must provide 10 distinct default stamps");
    const stampIds = new Set(DEFAULT_STAMPS.map((s) => s.id));
    assert.equal(stampIds.size, 10, "All 10 default stamps must have unique IDs");
    assert.ok(CARD_THEME_PRESETS.length >= 6, "Must provide student card theme presets");

    const qcTeacher = await prisma.user.create({
      data: {
        id: "qc_teacher",
        firstName: "Card",
        lastName: "Teacher",
        email: "qc.teacher@apc.edu.ph",
        role: "TEACHER",
      },
    });
    const qcStudent = await prisma.user.create({
      data: {
        id: "qc_student",
        firstName: "Card",
        lastName: "Student",
        email: "qc.student@student.apc.edu.ph",
        studentId: "2099-970001",
        role: "STUDENT",
      },
    });
    const qcSec = await prisma.section.create({
      data: { code: "QC101", name: "Quest Card Section", term: "T", teacherId: qcTeacher.id },
    });
    await prisma.enrollment.create({
      data: { studentId: qcStudent.id, sectionId: qcSec.id },
    });

    // Exactly 1 default quest card is initialized automatically
    const initialCards = await ensureDefaultQuestCardForSection(qcSec.id);
    assert.equal(initialCards.length, 1, "Exactly 1 default quest card initialized");
    assert.equal(initialCards[0].isDefault, true);

    // Teacher can create additional quest cards
    const teacherSession = {
      userId: qcTeacher.id,
      email: qcTeacher.email,
      role: "TEACHER" as const,
      firstName: "Card",
      lastName: "Teacher",
      studentId: null,
      courseCode: null,
      mustChangePassword: false,
      portal: "teacher" as const,
    };
    const extraCard = await createManagedQuestCard(
      {
        sectionId: qcSec.id,
        title: "FINALS QUEST CARD",
        subtitle: "Capstone Milestones",
        defaultStampId: "gold-medal",
        themePreset: "midnight-ilustrado",
        isDefault: false,
      },
      teacherSession
    );
    assert.equal(extraCard.title, "FINALS QUEST CARD");
    assert.equal(extraCard.defaultStampId, "gold-medal");
    assert.equal(extraCard.isDefault, false);

    // Student can save and reset visual customization on their own card
    const savedCustom = await saveStudentQuestCardCustomization({
      studentUserId: qcStudent.id,
      rawBody: {
        sectionId: qcSec.id,
        questCardId: initialCards[0].id,
        themePreset: "emerald-kalayaan",
        outerBgColor: "#1E4D3B",
        surfaceBgColor: "#F4F8F4",
        accentColor: "#0E8F47",
        borderStyle: "ornate",
        bannerStyle: "manila-grid",
        showWatermark: false,
      },
    });
    assert.equal(savedCustom.outerBgColor, "#1E4D3B");
    assert.equal(savedCustom.borderStyle, "ornate");
    assert.equal(savedCustom.showWatermark, false);

    const resetCustom = await resetStudentQuestCardCustomization({
      studentUserId: qcStudent.id,
      sectionId: qcSec.id,
      questCardId: initialCards[0].id,
    });
    assert.equal(resetCustom.themePreset, "heritage-parchment");
    assert.equal(resetCustom.showWatermark, true);

    // Non-default card can be deleted
    const delRes = await deleteManagedQuestCard(extraCard.id, teacherSession);
    assert.equal(delRes.deleted, true);
  }

  // 17. Brevo student reminder validation and safe fallback
  const validNotify = notifyStudentSchema.safeParse({
    studentId: "stu_123",
    sectionId: "sec_456",
    customNote: "Please complete tasks before Friday.",
  });
  assert.equal(validNotify.success, true);

  const invalidNotify = notifyStudentSchema.safeParse({
    studentId: "",
    sectionId: "sec_456",
  });
  assert.equal(invalidNotify.success, false);

  const longNoteNotify = notifyStudentSchema.safeParse({
    studentId: "stu_123",
    sectionId: "sec_456",
    customNote: "a".repeat(501),
  });
  assert.equal(longNoteNotify.success, false);

  // Student name formatting helpers
  assert.equal(
    formatStudentDisplayName({
      firstName: "Jose",
      middleName: "Protacio",
      lastName: "Rizal",
    }),
    "Jose Protacio Rizal"
  );
  assert.equal(
    formatStudentFormalName({
      firstName: "Jose",
      middleName: "Protacio",
      lastName: "Rizal",
    }),
    "Rizal, Jose Protacio"
  );

  // Brevo helper safe fallback without throwing unhandled exceptions
  const brevoFallback = await sendStudentReminderEmail({
    student: {
      id: "stu_1",
      firstName: "Jose",
      lastName: "Rizal",
      email: "jrizal@student.apc.edu.ph",
    },
    section: {
      id: "sec_1",
      code: "RIZAL101",
      name: "Life and Works of Rizal",
      term: "Term 2 AY 2026-2027",
    },
    teacherName: "Prof. Blumentritt",
    quests: [
      {
        id: "q_1",
        taskNumber: 1,
        title: "Introduction to Rizal",
        submissionStatus: "STAMPED",
      },
      {
        id: "q_2",
        taskNumber: 2,
        title: "Noli Me Tangere",
        submissionStatus: "NEEDS_REVISION",
        teacherFeedback: "Please update your link.",
      },
      {
        id: "q_3",
        taskNumber: 3,
        title: "El Filibusterismo",
        submissionStatus: "NOT_STARTED",
        deadline: new Date(Date.now() - 86400000).toISOString(),
      },
    ],
  });
  assert.equal(typeof brevoFallback.ok, "boolean");
  // In test environment without real key, it returns ok: false with informative error instead of throwing
  if (!process.env.BREVO_API_KEY) {
    assert.equal(brevoFallback.ok, false);
    assert.ok(brevoFallback.error?.includes("BREVO_API_KEY"));
  }

  // 18. Supabase backend: EmailDigestLog.htmlPreview is lazy (not in table snapshots).
  //     Keep last: it points the adapter at a fake PostgREST for its duration.
  await runAdapterLazyColumnChecks();

  console.log("ALL CORE VERIFICATION CHECKS PASSED!");
}

run()
  .catch((err) => {
    console.error("Verification failed:", err);
    process.exitCode = 1;
  })
  .finally(cleanupTestDb);
