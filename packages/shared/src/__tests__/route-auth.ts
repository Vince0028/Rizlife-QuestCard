/**
 * HTTP-layer authorization checks for the shared workspace routes (teacher + admin
 * portals) and the shared portal middleware. Handlers run against the throwaway local
 * JSON DB from ./test-env with an injected session.
 */
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { NextRequest } from "next/server";
import { prisma } from "../db";
import { PORTAL_COOKIES, signSessionToken } from "../auth";
import { createPortalMiddleware } from "../portal-middleware";
import { createWorkspaceRoutes, type RouteHandler } from "../workspace-routes";
import { computeLeaderboard } from "../leaderboard";
import type { PortalKey, SessionPayload } from "../types";

const BASE = "http://localhost:3002/api/workspace";

function session(
  userId: string,
  role: SessionPayload["role"],
  portal: PortalKey = role === "ADMIN" ? "admin" : "teacher"
): SessionPayload {
  return {
    userId,
    email: `${userId}@apc.edu.ph`,
    role,
    firstName: "Route",
    lastName: userId,
    studentId: null,
    courseCode: null,
    mustChangePassword: false,
    portal,
  };
}

let current: SessionPayload | null = null;
const routes = createWorkspaceRoutes(async () => current);

function json(method: string, body?: unknown): RequestInit {
  return body === undefined
    ? { method }
    : { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

async function call(
  handler: RouteHandler<any>, // eslint-disable-line @typescript-eslint/no-explicit-any
  path: string,
  init: RequestInit,
  params: Record<string, string> = {}
) {
  const res = await handler(new Request(`${BASE}${path}`, init), {
    params: Promise.resolve(params),
  });
  return res;
}

export async function runRouteAuthChecks() {
  // --- Fixtures: teacher A owns section A, teacher B owns section B ---------------
  const mkUser = (id: string, role: "TEACHER" | "ADMIN" | "STUDENT", extra: object = {}) =>
    prisma.user.create({
      data: { id, firstName: "Route", lastName: id, email: `${id}@apc.edu.ph`, role, ...extra },
    });
  await mkUser("rt_teacher_a", "TEACHER");
  await mkUser("rt_teacher_b", "TEACHER");
  await mkUser("rt_admin", "ADMIN");
  const student = await mkUser("rt_student", "STUDENT", {
    studentId: "2099-900001",
    email: "rt_student@student.apc.edu.ph",
  });
  const secA = await prisma.section.create({
    data: { code: "ROUTEA", name: "Route A", term: "T", teacherId: "rt_teacher_a" },
  });
  await prisma.section.create({
    data: { code: "ROUTEB", name: "Route B", term: "T", teacherId: "rt_teacher_b" },
  });
  await prisma.enrollment.create({ data: { studentId: student.id, sectionId: secA.id } });
  const quest = await prisma.quest.create({
    data: { sectionId: secA.id, taskNumber: 1, title: "Route quest", description: "Do it." },
  });
  await prisma.submission.create({
    data: {
      questId: quest.id,
      studentId: student.id,
      status: "PENDING_REVIEW",
      submissionUrl: "https://www.openlearning.com/apc/post/route",
      submittedAt: new Date(),
      firstSubmittedAt: new Date(),
    },
  });
  const log = await prisma.emailDigestLog.create({
    data: {
      teacherId: "rt_teacher_a",
      sectionId: secA.id,
      recipientEmail: "rt_teacher_a@apc.edu.ph",
      subject: "Route digest",
      submissionCount: 1,
      triggerType: "MANUAL",
      deliveryStatus: "PREVIEW_ONLY",
      htmlPreview: "<p>route</p>",
    },
  });

  const s = { sectionId: secA.id };
  const importForm = () => {
    const form = new FormData();
    form.set("sectionId", secA.id);
    form.set(
      "file",
      new File(
        ["Student ID,Last Name,First Name,APC Email\n2099-900002,Route,Imported,rt.imported@student.apc.edu.ph"],
        "roster.csv",
        { type: "text/csv" }
      )
    );
    return { method: "POST", body: form } as RequestInit;
  };

  // Every handler that touches section A's data. Read-only / idempotent where possible
  // so the same table can be replayed for each caller.
  const sectionScoped: Array<[string, () => Promise<Response>]> = [
    ["section.GET", () => call(routes.section.GET, `/sections/${secA.id}`, json("GET"), s)],
    ["section.PATCH", () => call(routes.section.PATCH, `/sections/${secA.id}`, json("PATCH", { name: "Route A" }), s)],
    ["sectionExport.GET", () => call(routes.sectionExport.GET, `/sections/${secA.id}/export?format=csv`, json("GET"), s)],
    ["sectionDigest.POST", () => call(routes.sectionDigest.POST, `/sections/${secA.id}/digest`, json("POST"), s)],
    ["digestLog.GET", () => call(routes.digestLog.GET, `/sections/${secA.id}/digest-logs/${log.id}`, json("GET"), { ...s, logId: log.id })],
    ["quests.POST", () => call(routes.quests.POST, "/quests", json("POST", { sectionId: secA.id, title: "Extra quest", description: "More.", category: "REFLECTION" }))],
    ["quest.PATCH", () => call(routes.quest.PATCH, `/quests/${quest.id}`, json("PATCH", { title: "Route quest" }), { questId: quest.id })],
    ["questReorder.POST", () => call(routes.questReorder.POST, `/quests/${quest.id}/reorder`, json("POST", { direction: "UP" }), { questId: quest.id })],
    ["students.POST", () => call(routes.students.POST, "/students", json("POST", { sectionId: secA.id, studentId: "2099-900001", firstName: "Route", lastName: "rt_student", email: "rt_student@student.apc.edu.ph" }))],
    ["student.PATCH", () => call(routes.student.PATCH, `/students/${student.id}`, json("PATCH", { courseCode: "BSIT" }), { studentId: student.id })],
    ["studentResetPassword.POST", () => call(routes.studentResetPassword.POST, `/students/${student.id}/reset-password`, json("POST", { newPassword: "Route@2099" }), { studentId: student.id })],
    ["studentsImport.POST", () => call(routes.studentsImport.POST, "/students/import", importForm())],
    ["studentsAssignTrack.POST", () => call(routes.studentsAssignTrack.POST, "/students/assign-track", json("POST", { sectionId: secA.id, studentIds: [student.id], finalsTrack: "SYSTEM" }))],
    ["submissionReview.POST", () => call(routes.submissionReview.POST, "/submissions/review", json("POST", { questId: quest.id, studentId: student.id, action: "NEEDS_REVISION", teacherFeedback: "Again" }))],
  ];
  const destructive: Array<[string, () => Promise<Response>]> = [
    ["sectionEnrollment.DELETE", () => call(routes.sectionEnrollment.DELETE, `/sections/${secA.id}/enrollments/${student.id}`, json("DELETE"), { ...s, studentId: student.id })],
    ["quest.DELETE", () => call(routes.quest.DELETE, `/quests/${quest.id}`, json("DELETE"), { questId: quest.id })],
    ["section.DELETE", () => call(routes.section.DELETE, `/sections/${secA.id}`, json("DELETE"), s)],
  ];
  const unscoped: Array<[string, () => Promise<Response>]> = [
    ["sections.GET", () => call(routes.sections.GET, "/sections", json("GET"))],
    ["sections.POST", () => call(routes.sections.POST, "/sections", json("POST", { code: "ROUTEX", name: "Route X" }))],
    ["studentsTemplate.GET", () => call(routes.studentsTemplate.GET, "/students/template", json("GET"))],
  ];

  // 1) No session -> 401 everywhere (nothing is executed, so destructive calls are safe).
  current = null;
  for (const [name, run] of [...unscoped, ...sectionScoped, ...destructive]) {
    assert.equal((await run()).status, 401, `${name} without a session must be 401`);
  }

  // 2) Teacher B can't touch section A.
  current = session("rt_teacher_b", "TEACHER");
  for (const [name, run] of [...sectionScoped, ...destructive]) {
    const res = await run();
    assert.equal(res.status, 403, `${name} by another teacher must be 403 (got ${res.status}: ${(await res.text()).slice(0, 200)})`);
  }
  const listB = (await (await unscoped[0][1]()).json()) as { sections: { id: string }[] };
  assert.ok(!listB.sections.some((x) => x.id === secA.id), "teacher B's section list excludes section A");

  // 3) The owning teacher, then the admin override, succeed.
  for (const actor of [session("rt_teacher_a", "TEACHER"), session("rt_admin", "ADMIN")]) {
    current = actor;
    for (const [name, run] of sectionScoped) {
      const res = await run();
      assert.ok(res.ok, `${name} by ${actor.userId} should succeed (got ${res.status}: ${(await res.text()).slice(0, 200)})`);
    }
  }
  const preview = (await (await sectionScoped[4][1]()).json()) as { html: string };
  assert.equal(preview.html, "<p>route</p>", "digest log preview returns the stored HTML");
  const listA = (await (await unscoped[0][1]()).json()) as { sections: { id: string }[] };
  assert.ok(listA.sections.some((x) => x.id === secA.id), "admin sees section A");

  // 3b) Co-teachers: the admin adds teacher B to section A -> full access; removing revokes it.
  const setCoTeachers = (ids: string[]) =>
    call(routes.section.PATCH, `/sections/${secA.id}`, json("PATCH", { coTeacherIds: ids }), s);
  current = session("rt_admin", "ADMIN");
  assert.ok((await setCoTeachers(["rt_teacher_b", "rt_teacher_a"])).ok, "admin sets co-teachers");
  const coRows = await prisma.sectionTeacher.findMany({ where: { sectionId: secA.id } });
  assert.deepEqual(
    coRows.map((r) => r.teacherId),
    ["rt_teacher_b"],
    "the primary teacher is never stored as a co-teacher"
  );
  current = session("rt_teacher_b", "TEACHER");
  for (const [name, run] of sectionScoped) {
    const res = await run();
    assert.ok(res.ok, `${name} by co-teacher should succeed (got ${res.status}: ${(await res.text()).slice(0, 200)})`);
  }
  const listCo = (await (await unscoped[0][1]()).json()) as { sections: { id: string }[] };
  assert.ok(listCo.sections.some((x) => x.id === secA.id), "co-teacher's section list includes section A");
  assert.ok(listCo.sections.length >= 2, "co-teacher still sees their own section too");
  // A teacher can't change the co-teacher list (admin-only field is ignored).
  await setCoTeachers([]);
  assert.equal(await prisma.sectionTeacher.count({ where: { sectionId: secA.id } }), 1);
  current = session("rt_admin", "ADMIN");
  assert.ok((await setCoTeachers([])).ok, "admin clears co-teachers");
  current = session("rt_teacher_b", "TEACHER");
  assert.equal((await sectionScoped[0][1]()).status, 403, "removed co-teacher loses access");

  // A digest log from section A can't be read through another section's URL.
  current = session("rt_teacher_b", "TEACHER");
  const secBId = (await prisma.section.findFirst({ where: { code: "ROUTEB" } }))!.id;
  const crossLog = await call(
    routes.digestLog.GET,
    `/sections/${secBId}/digest-logs/${log.id}`,
    json("GET"),
    { sectionId: secBId, logId: log.id }
  );
  assert.equal(crossLog.status, 404, "digest log is scoped to its own section");

  current = session("rt_teacher_a", "TEACHER");
  for (const [name, run] of destructive) {
    const res = await run();
    assert.ok(res.ok, `${name} by the owner should succeed (got ${res.status}: ${(await res.text()).slice(0, 200)})`);
  }
  current = null;

  await runStudentScopingChecks();
  await runExemptionChecks();
  await runPortalMiddlewareChecks();
}

/** M2/L4: linking existing accounts, shared students, email domain, import row numbers. */
async function runStudentScopingChecks() {
  const secC = await prisma.section.create({
    data: { code: "ROUTEC", name: "Route C", term: "T", teacherId: "rt_teacher_a" },
  });
  const secD = await prisma.section.create({
    data: { code: "ROUTED", name: "Route D", term: "T", teacherId: "rt_teacher_b" },
  });
  const solo = await prisma.user.create({
    data: {
      id: "rt_solo", firstName: "Solo", lastName: "Student", role: "STUDENT",
      studentId: "2099-910001", email: "rt.solo@student.apc.edu.ph",
    },
  });
  const shared = await prisma.user.create({
    data: {
      id: "rt_shared", firstName: "Shared", lastName: "Student", role: "STUDENT",
      studentId: "2099-910002", email: "rt.shared@student.apc.edu.ph",
    },
  });
  await prisma.enrollment.create({ data: { studentId: solo.id, sectionId: secC.id } });
  await prisma.enrollment.create({ data: { studentId: shared.id, sectionId: secC.id } });
  await prisma.enrollment.create({ data: { studentId: shared.id, sectionId: secD.id } });

  current = session("rt_teacher_a", "TEACHER");
  const enroll = (body: object) =>
    call(routes.students.POST, "/students", json("POST", { sectionId: secC.id, firstName: "X", lastName: "Y", ...body }));

  // Linking an existing account needs BOTH the Student ID and the email to match it.
  const emailOnly = await enroll({ studentId: "2099-919999", email: "rt.shared@student.apc.edu.ph" });
  assert.equal(emailOnly.status, 409, "email match with a different Student ID is refused");
  const idOnly = await enroll({ studentId: "2099-910002", email: "someone.else@student.apc.edu.ph" });
  assert.equal(idOnly.status, 409, "Student ID match with a different email is refused");
  const both = await enroll({ studentId: "2099-910001", email: "rt.solo@student.apc.edu.ph" });
  assert.equal(both.status, 201, "exact match links the existing account");
  const wrongDomain = await enroll({ studentId: "2099-919998", email: "new.person@gmail.com" });
  assert.equal(wrongDomain.status, 400, "non-student email domains are refused");
  assert.match(((await wrongDomain.json()) as { error: string }).error, /@student\.apc\.edu\.ph/);

  // Shared student (also in teacher B's section): no password reset / identity edits.
  const reset = (id: string) =>
    call(routes.studentResetPassword.POST, `/students/${id}/reset-password`, json("POST", { newPassword: "Route@2099" }), { studentId: id });
  const patch = (id: string, body: object) =>
    call(routes.student.PATCH, `/students/${id}`, json("PATCH", body), { studentId: id });
  assert.equal((await reset(shared.id)).status, 403, "shared student's password is admin-only");
  assert.equal((await patch(shared.id, { email: "rt.shared2@student.apc.edu.ph" })).status, 403);
  assert.equal((await patch(shared.id, { studentId: "2099-910099" })).status, 403);
  assert.equal((await patch(shared.id, { courseCode: "BSCS" })).status, 200, "non-identity edits are fine");
  assert.equal((await reset(solo.id)).status, 200, "only-my-section student can be reset");
  assert.equal((await patch(solo.id, { email: "rt.solo@gmail.com" })).status, 400, "domain enforced on edit");

  current = session("rt_admin", "ADMIN");
  assert.equal((await reset(shared.id)).status, 200, "admins can reset shared students");

  // L4: import errors keep the source row numbers; parse errors count as skipped.
  current = session("rt_teacher_a", "TEACHER");
  const csv = [
    "Student ID,Last Name,First Name,APC Email",
    "2099-920001,Row,Two,row.two@student.apc.edu.ph",
    "",
    ",Row,Four,row.four@student.apc.edu.ph",
    "2099-920005,Row,Five,row.five@gmail.com",
    "2099-920006,Row,Six,row.six@student.apc.edu.ph",
  ].join("\r\n");
  const form = new FormData();
  form.set("sectionId", secC.id);
  form.set("file", new File([csv], "roster.csv", { type: "text/csv" }));
  const imported = (await (await call(routes.studentsImport.POST, "/students/import", { method: "POST", body: form })).json()) as {
    totalParsed: number;
    createdCount: number;
    skippedCount: number;
    errors: { rowNumber: number; message: string }[];
  };
  assert.equal(imported.createdCount, 2);
  assert.equal(imported.skippedCount, 2, "parse errors and failed rows are both skipped");
  assert.equal(imported.totalParsed, 4);
  assert.deepEqual(imported.errors.map((e) => e.rowNumber), [4, 5], "errors cite the real file lines");

  // Full .xlsx template download + modified .xlsx import round-trip
  const tplRes = await call(routes.studentsTemplate.GET, "/students/template", json("GET"));
  assert.equal(tplRes.status, 200);
  assert.match(tplRes.headers.get("content-type") ?? "", /spreadsheetml\.sheet/);
  const tplWb = new ExcelJS.Workbook();
  await tplWb.xlsx.load(await tplRes.arrayBuffer());
  assert.ok(tplWb.worksheets[0], "template has a worksheet");

  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet("Roster");
  sheet.addRow(["Last Name", "First Name", "Middle Name", "Student ID", "Course Code", "Email"]);
  sheet.addRow(["Dela Cruz", "Juan", "Reyes", "2099-930010", "BSIT", "j.delacruz10@student.apc.edu.ph"]);
  sheet.addRow(["Two", "Row", "UpdatedMiddle", "2099-920001", "BSCS", "row.two@student.apc.edu.ph"]);
  sheet.addRow(["Duplicate", "Id", "", "2099-930010", "BSIT", "dup.id@student.apc.edu.ph"]);
  sheet.addRow(["Bad", "Email", "", "2099-930011", "BSIT", "not-an-email"]);
  const xlsxBuf = Buffer.from(await wb.xlsx.writeBuffer());

  const xlsxForm = new FormData();
  xlsxForm.set("sectionId", secC.id);
  xlsxForm.set(
    "file",
    new File([new Uint8Array(xlsxBuf)], "roster.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    })
  );
  const xlsxImported = (await (
    await call(routes.studentsImport.POST, "/students/import", { method: "POST", body: xlsxForm })
  ).json()) as {
    totalParsed: number;
    createdCount: number;
    enrolledExistingCount: number;
    updatedCount: number;
    skippedCount: number;
    errors: { rowNumber: number; message: string }[];
  };
  assert.equal(xlsxImported.totalParsed, 4);
  assert.equal(xlsxImported.createdCount, 1);
  assert.equal(xlsxImported.enrolledExistingCount, 1);
  assert.equal(xlsxImported.updatedCount, 1);
  assert.equal(xlsxImported.skippedCount, 2);
  assert.deepEqual(
    xlsxImported.errors.map((e) => e.rowNumber),
    [4, 5],
    "XLSX duplicate and malformed email rows report exact row numbers"
  );
  const createdUser = await prisma.user.findUnique({
    where: { email: "j.delacruz10@student.apc.edu.ph" },
  });
  assert.ok(createdUser);
  assert.equal(createdUser.lastName, "Dela Cruz");
  assert.equal(createdUser.firstName, "Juan");
  assert.equal(createdUser.middleName, "Reyes");
  assert.equal(createdUser.mustChangePassword, true);
  assert.ok(createdUser.passwordHash, "default hashed password initialized");

  // Unsupported extension is rejected with 400
  const badExtForm = new FormData();
  badExtForm.set("sectionId", secC.id);
  badExtForm.set("file", new File(["hello"], "roster.txt", { type: "text/plain" }));
  const badExtRes = await call(routes.studentsImport.POST, "/students/import", {
    method: "POST",
    body: badExtForm,
  });
  assert.equal(badExtRes.status, 400);

  current = null;
}

async function runPortalMiddlewareChecks() {
  const token = (portal: PortalKey, role: SessionPayload["role"], mustChangePassword = false) =>
    signSessionToken({ ...session(`mw_${portal}`, role, portal), mustChangePassword });
  const request = (portal: PortalKey, path: string, cookie?: string) =>
    new NextRequest(`http://localhost:3002${path}`, {
      headers: cookie ? { cookie: `${PORTAL_COOKIES[portal]}=${cookie}` } : {},
    });
  const passes = (res: Response) => res.headers.get("x-middleware-next") === "1";

  const teacherMw = createPortalMiddleware("teacher", { publicPrefixes: ["/api/cron/"] });
  const studentMw = createPortalMiddleware("student");

  // A student token presented on the teacher portal is not a teacher session.
  const studentToken = await token("student", "STUDENT");
  const apiRes = await teacherMw(request("teacher", "/api/workspace/sections", studentToken));
  assert.equal(apiRes.status, 401, "teacher API rejects a student-portal token");
  const pageRes = await teacherMw(request("teacher", "/dashboard", studentToken));
  assert.equal(pageRes.status, 307);
  assert.ok(pageRes.headers.get("location")?.includes("/login?error=unauthorized"));
  assert.match(pageRes.headers.get("set-cookie") ?? "", /rizlife_teacher_session=;/, "bad cookie cleared");

  // Valid session passes; forced password change redirects pages but not APIs.
  const teacherToken = await token("teacher", "TEACHER");
  assert.ok(passes(await teacherMw(request("teacher", "/dashboard", teacherToken))));
  const mustChange = await token("teacher", "TEACHER", true);
  const forced = await teacherMw(request("teacher", "/dashboard", mustChange));
  assert.ok(forced.headers.get("location")?.endsWith("/change-password"));

  // /api/cron/ is public on the teacher portal only; /api/auth/ is public everywhere.
  assert.ok(passes(await teacherMw(request("teacher", "/api/cron/digest"))));
  assert.equal((await studentMw(request("student", "/api/cron/digest"))).status, 401);
  assert.ok(passes(await studentMw(request("student", "/api/auth/login"))));

  // Origin check on state-changing API calls (login included).
  const write = (path: string, headers: Record<string, string>) =>
    new NextRequest(`http://localhost:3002${path}`, { method: "POST", headers });
  const evil = await teacherMw(write("/api/auth/login", { origin: "https://evil.example" }));
  assert.equal(evil.status, 403, "cross-origin POST to login is blocked");
  const evilApi = await teacherMw(
    write("/api/workspace/quests", { origin: "https://evil.example", cookie: `${PORTAL_COOKIES.teacher}=${teacherToken}` })
  );
  assert.equal(evilApi.status, 403, "cross-origin POST with a valid session is blocked");
  assert.equal(
    (await teacherMw(write("/api/auth/login", { "sec-fetch-site": "cross-site" }))).status,
    403,
    "browser-marked cross-site POST without Origin is blocked"
  );
  assert.ok(passes(await teacherMw(write("/api/auth/login", { origin: "http://localhost:3002" }))), "same-origin POST passes");
  assert.ok(passes(await teacherMw(write("/api/auth/login", {}))), "non-browser POST without Origin passes");
  assert.ok(passes(await teacherMw(new NextRequest("http://localhost:3002/api/cron/digest", { headers: { origin: "https://evil.example" } }))), "GETs are not origin-checked");
}

/** Exempt students + exempt tasks + Auto Stamp (and undo), incl. authorization. */
async function runExemptionChecks() {
  const sec = await prisma.section.create({
    data: { code: "ROUTEE", name: "Route E", term: "T", teacherId: "rt_teacher_a" },
  });
  const mkStudent = (id: string, n: number) =>
    prisma.user.create({
      data: {
        id, firstName: "Ex", lastName: id, role: "STUDENT",
        studentId: `2099-96000${n}`, email: `${id}@student.apc.edu.ph`,
      },
    });
  const sys = await mkStudent("rt_ex_sys", 1);
  const mod = await mkStudent("rt_ex_mod", 2);
  for (const st of [sys, mod]) {
    await prisma.enrollment.create({ data: { studentId: st.id, sectionId: sec.id } });
  }
  const q1 = await prisma.quest.create({
    data: { sectionId: sec.id, taskNumber: 1, title: "Module 1", description: "Do it." },
  });
  const q2 = await prisma.quest.create({
    data: { sectionId: sec.id, taskNumber: 2, title: "Module 2", description: "Do it." },
  });
  // The exempt student already has a real stamp on q2: Auto Stamp must leave it alone.
  await prisma.submission.create({
    data: {
      questId: q2.id, studentId: sys.id, status: "STAMPED",
      submissionUrl: "https://www.openlearning.com/apc/post/real",
      submittedAt: new Date(), firstSubmittedAt: new Date(), stampedAt: new Date(),
    },
  });

  const markExempt = (isExempt: boolean, studentIds = [sys.id]) =>
    call(routes.studentsExempt.POST, "/students/exempt", json("POST", { sectionId: sec.id, studentIds, isExempt }));
  const setQuestExempt = (questId: string, on: boolean) =>
    call(routes.quest.PATCH, `/quests/${questId}`, json("PATCH", { exemptForMarked: on }), { questId });
  const autoStamp = () =>
    call(routes.sectionAutoStamp.POST, `/sections/${sec.id}/auto-stamp`, json("POST"), { sectionId: sec.id });
  const sub = (questId: string, studentId: string) =>
    prisma.submission.findUnique({ where: { questId_studentId: { questId, studentId } } });

  // Another teacher can't mark, flag or auto-stamp.
  current = session("rt_teacher_b", "TEACHER");
  assert.equal((await markExempt(true)).status, 403, "other teacher can't mark exempt");
  assert.equal((await setQuestExempt(q1.id, true)).status, 403, "other teacher can't flag a task");
  assert.equal((await autoStamp()).status, 403, "other teacher can't auto-stamp");

  current = session("rt_teacher_a", "TEACHER");
  assert.equal((await autoStamp()).status, 400, "auto-stamp needs exempt students and tasks");
  assert.ok((await markExempt(true)).ok);
  assert.ok((await setQuestExempt(q1.id, true)).ok);
  assert.ok((await setQuestExempt(q2.id, true)).ok);
  const res = (await (await autoStamp()).json()) as { stamped: number; skipped: number };
  assert.deepEqual(res, { success: true, stamped: 1, skipped: 1 } as unknown as typeof res);

  const auto = await sub(q1.id, sys.id);
  assert.equal(auto?.status, "STAMPED");
  assert.equal(auto?.exempted, true, "auto-stamp is flagged exempted");
  assert.equal(auto?.submissionUrl, null);
  assert.equal((await sub(q2.id, sys.id))?.exempted, false, "real stamp untouched");
  assert.equal(await sub(q1.id, mod.id), null, "non-exempt student isn't stamped");

  // Workspace payload carries the flags for the UI.
  const ws = (await (await call(routes.section.GET, `/sections/${sec.id}`, json("GET"), { sectionId: sec.id })).json()) as {
    students: { id: string; isExempt?: boolean }[];
    quests: { id: string; exemptForMarked?: boolean }[];
  };
  assert.equal(ws.students.find((s) => s.id === sys.id)?.isExempt, true);
  assert.equal(ws.quests.find((q) => q.id === q1.id)?.exemptForMarked, true);

  // Un-flagging a task removes only its auto-stamps.
  assert.ok((await setQuestExempt(q1.id, false)).ok);
  assert.equal((await sub(q1.id, sys.id))?.status, "NOT_STARTED", "auto-stamp removed with the task flag");
  assert.equal((await sub(q2.id, sys.id))?.status, "STAMPED", "real stamp survives");

  // Re-stamp, then unmarking the student removes their auto-stamps.
  assert.ok((await setQuestExempt(q1.id, true)).ok);
  assert.ok((await autoStamp()).ok);
  assert.equal((await sub(q1.id, sys.id))?.exempted, true);
  const unmark = (await (await markExempt(false)).json()) as { removedStamps: number };
  assert.equal(unmark.removedStamps, 1, "unmarking removes the student's auto-stamps");
  assert.equal((await sub(q1.id, sys.id))?.status, "NOT_STARTED");
  assert.equal((await sub(q2.id, sys.id))?.status, "STAMPED", "real stamp survives unmarking");
  current = null;

  // Leaderboard: an exempt stamp counts toward completion but not toward speed.
  const t = "2026-01-01T00:00:00.000Z";
  const [row] = computeLeaderboard(
    [{ id: "s", studentId: null, firstName: "A", lastName: "B", courseCode: null }],
    [{ studentId: "s", questId: "q", status: "STAMPED", exempted: true, firstSubmittedAt: null, submittedAt: null, stampedAt: t }],
    2
  );
  assert.equal(row.stampedCount, 1, "exempt stamp counts toward completion");
  assert.equal(row.achievedAt, null, "exempt stamp has no speed timestamp");
}
