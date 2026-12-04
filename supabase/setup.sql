-- ============================================================================
-- RizLife QuestCard Management System — Complete Supabase SQL Setup & Seed
-- Paste this entire script into: Supabase Dashboard -> SQL Editor -> New Query
-- Safe to re-run multiple times (idempotent).
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS "public";

-- 1. Enums
DO $$ BEGIN
  CREATE TYPE "Role" AS ENUM ('STUDENT', 'TEACHER', 'ADMIN');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "QuestCategory" AS ENUM ('SELF_PACED', 'ON_SITE_LIBRARY', 'CREATIVE_OUTPUT', 'REFLECTION');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "SubmissionStatus" AS ENUM ('NOT_STARTED', 'PENDING_REVIEW', 'STAMPED', 'NEEDS_REVISION');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "FinalsTrack" AS ENUM ('UNDECIDED', 'SYSTEM', 'OPENLEARNING_MODULE');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- 2. Tables
CREATE TABLE IF NOT EXISTS "User" (
    "id" TEXT NOT NULL,
    "studentId" TEXT,
    "firstName" TEXT NOT NULL,
    "middleName" TEXT,
    "lastName" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT,
    "role" "Role" NOT NULL DEFAULT 'STUDENT',
    "courseCode" TEXT,
    "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "microsoftOid" TEXT,
    "sessionVersion" INTEGER NOT NULL DEFAULT 0,
    "tempPasswordExpiresAt" TIMESTAMP(3),
    "failedLoginCount" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Section" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "term" TEXT NOT NULL,
    "teacherId" TEXT,
    "leaderboardVisible" BOOLEAN NOT NULL DEFAULT false,
    "digestThreshold" INTEGER NOT NULL DEFAULT 20,
    "digestEnabled" BOOLEAN NOT NULL DEFAULT true,
    "lastDigestSentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Section_pkey" PRIMARY KEY ("id")
);

-- Co-teachers (Section."teacherId" stays the primary teacher)
CREATE TABLE IF NOT EXISTS "SectionTeacher" (
    "id" TEXT NOT NULL,
    "sectionId" TEXT NOT NULL,
    "teacherId" TEXT NOT NULL,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SectionTeacher_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Enrollment" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "sectionId" TEXT NOT NULL,
    "finalsTrack" "FinalsTrack" NOT NULL DEFAULT 'UNDECIDED',
    "assignedModuleTitle" TEXT,
    "assignedModuleUrl" TEXT,
    "enrolledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Enrollment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Quest" (
    "id" TEXT NOT NULL,
    "sectionId" TEXT NOT NULL,
    "taskNumber" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" "QuestCategory" NOT NULL DEFAULT 'SELF_PACED',
    "openlearningUrl" TEXT,
    "startDate" TIMESTAMP(3),
    "deadline" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Quest_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Submission" (
    "id" TEXT NOT NULL,
    "questId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "submissionUrl" TEXT,
    "studentNote" TEXT,
    "status" "SubmissionStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "teacherFeedback" TEXT,
    "firstSubmittedAt" TIMESTAMP(3),
    "submittedAt" TIMESTAMP(3),
    "stampedAt" TIMESTAMP(3),
    "stampedById" TEXT,
    "includedInDigest" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Submission_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "EmailDigestLog" (
    "id" TEXT NOT NULL,
    "teacherId" TEXT NOT NULL,
    "sectionId" TEXT NOT NULL,
    "recipientEmail" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "submissionCount" INTEGER NOT NULL,
    "triggerType" TEXT NOT NULL,
    "deliveryStatus" TEXT NOT NULL,
    "htmlPreview" TEXT NOT NULL,
    "errorMessage" TEXT,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EmailDigestLog_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "SystemSetting" (
    "id" TEXT NOT NULL DEFAULT 'global',
    "activeTerm" TEXT NOT NULL DEFAULT 'Term 2 AY 2026-2027',
    "defaultDigestThreshold" INTEGER NOT NULL DEFAULT 20,
    "digestCronSchedule" TEXT NOT NULL DEFAULT '0 8,17 * * *',
    "emailProvider" TEXT NOT NULL DEFAULT 'preview',
    "emailFromAddress" TEXT NOT NULL DEFAULT 'RizLife QuestCard <noreply@rizlife.apc.edu.ph>',
    "allowedStudentDomain" TEXT NOT NULL DEFAULT 'student.apc.edu.ph',
    "allowedStaffDomain" TEXT NOT NULL DEFAULT 'apc.edu.ph',
    "microsoftSsoEnabled" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SystemSetting_pkey" PRIMARY KEY ("id")
);

-- Columns added after a table was first created (re-runs on older databases)
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "sessionVersion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "tempPasswordExpiresAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "failedLoginCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "lockedUntil" TIMESTAMP(3);
ALTER TABLE "Enrollment" ADD COLUMN IF NOT EXISTS "isExempt" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Quest" ADD COLUMN IF NOT EXISTS "exemptForMarked" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Submission" ADD COLUMN IF NOT EXISTS "exempted" BOOLEAN NOT NULL DEFAULT false;

-- 3. Indexes
CREATE UNIQUE INDEX IF NOT EXISTS "User_studentId_key" ON "User"("studentId");
CREATE UNIQUE INDEX IF NOT EXISTS "User_email_key" ON "User"("email");
CREATE UNIQUE INDEX IF NOT EXISTS "User_microsoftOid_key" ON "User"("microsoftOid");
CREATE INDEX IF NOT EXISTS "Section_teacherId_idx" ON "Section"("teacherId");
CREATE UNIQUE INDEX IF NOT EXISTS "Section_code_term_key" ON "Section"("code", "term");
CREATE UNIQUE INDEX IF NOT EXISTS "SectionTeacher_sectionId_teacherId_key" ON "SectionTeacher"("sectionId", "teacherId");
CREATE INDEX IF NOT EXISTS "SectionTeacher_teacherId_idx" ON "SectionTeacher"("teacherId");
CREATE INDEX IF NOT EXISTS "Enrollment_sectionId_idx" ON "Enrollment"("sectionId");
CREATE UNIQUE INDEX IF NOT EXISTS "Enrollment_studentId_sectionId_key" ON "Enrollment"("studentId", "sectionId");
CREATE INDEX IF NOT EXISTS "Quest_sectionId_idx" ON "Quest"("sectionId");
CREATE UNIQUE INDEX IF NOT EXISTS "Quest_sectionId_taskNumber_key" ON "Quest"("sectionId", "taskNumber");
CREATE INDEX IF NOT EXISTS "Submission_status_includedInDigest_idx" ON "Submission"("status", "includedInDigest");
CREATE INDEX IF NOT EXISTS "Submission_studentId_idx" ON "Submission"("studentId");
CREATE UNIQUE INDEX IF NOT EXISTS "Submission_questId_studentId_key" ON "Submission"("questId", "studentId");
CREATE INDEX IF NOT EXISTS "EmailDigestLog_sectionId_sentAt_idx" ON "EmailDigestLog"("sectionId", "sentAt");

-- 4. Foreign Keys
DO $$ BEGIN
  ALTER TABLE "Section" ADD CONSTRAINT "Section_teacherId_fkey"
    FOREIGN KEY ("teacherId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "SectionTeacher" ADD CONSTRAINT "SectionTeacher_sectionId_fkey"
    FOREIGN KEY ("sectionId") REFERENCES "Section"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "SectionTeacher" ADD CONSTRAINT "SectionTeacher_teacherId_fkey"
    FOREIGN KEY ("teacherId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "Enrollment" ADD CONSTRAINT "Enrollment_studentId_fkey"
    FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "Enrollment" ADD CONSTRAINT "Enrollment_sectionId_fkey"
    FOREIGN KEY ("sectionId") REFERENCES "Section"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "Quest" ADD CONSTRAINT "Quest_sectionId_fkey"
    FOREIGN KEY ("sectionId") REFERENCES "Section"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "Submission" ADD CONSTRAINT "Submission_questId_fkey"
    FOREIGN KEY ("questId") REFERENCES "Quest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "Submission" ADD CONSTRAINT "Submission_studentId_fkey"
    FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "Submission" ADD CONSTRAINT "Submission_stampedById_fkey"
    FOREIGN KEY ("stampedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "EmailDigestLog" ADD CONSTRAINT "EmailDigestLog_teacherId_fkey"
    FOREIGN KEY ("teacherId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "EmailDigestLog" ADD CONSTRAINT "EmailDigestLog_sectionId_fkey"
    FOREIGN KEY ("sectionId") REFERENCES "Section"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 5. Global Settings Row
INSERT INTO "SystemSetting" (
  "id",
  "activeTerm",
  "defaultDigestThreshold",
  "digestCronSchedule",
  "emailProvider",
  "emailFromAddress",
  "allowedStudentDomain",
  "allowedStaffDomain",
  "microsoftSsoEnabled",
  "updatedAt"
) VALUES (
  'global',
  'Term 2 AY 2026-2027',
  20,
  '0 8,17 * * *',
  'preview',
  'RizLife QuestCard <noreply@rizlife.apc.edu.ph>',
  'student.apc.edu.ph',
  'apc.edu.ph',
  false,
  CURRENT_TIMESTAMP
)
ON CONFLICT ("id") DO NOTHING;

-- 6. Starter accounts: admin, a teacher, and a fictional demo student.
--    They are created WITHOUT a usable password (no password is ever stored in this
--    repository). Issue random, expiring temporary passwords with the script, run from
--    the repo with this project's credentials in .env:
--      npm run accounts:temp-passwords -- --emails admin@apc.edu.ph --apply
--    (see README -> "First admin"). Re-running this script never touches passwords.
INSERT INTO "User" (
  "id", "studentId", "firstName", "middleName", "lastName",
  "email", "passwordHash", "role", "courseCode",
  "mustChangePassword", "isActive", "createdAt", "updatedAt"
) VALUES
(
  'usr_admin_01',
  NULL,
  'RizLife',
  NULL,
  'Admin',
  'admin@apc.edu.ph',
  NULL,
  'ADMIN',
  NULL,
  true,
  true,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
),
(
  'usr_teacher_01',
  NULL,
  'Maria Clara',
  NULL,
  'de los Santos',
  'teacher@apc.edu.ph',
  NULL,
  'TEACHER',
  NULL,
  true,
  true,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
),
(
  'usr_student_demo',
  '2099-000001',
  'Juan Miguel',
  'Reyes',
  'Dela Cruz',
  'jdelacruz@student.apc.edu.ph',
  NULL,
  'STUDENT',
  'BSIT',
  true,
  true,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
)
ON CONFLICT ("email") DO UPDATE
SET
  "studentId" = EXCLUDED."studentId",
  "lastName" = EXCLUDED."lastName",
  "firstName" = EXCLUDED."firstName",
  "middleName" = EXCLUDED."middleName",
  "courseCode" = EXCLUDED."courseCode",
  "updatedAt" = CURRENT_TIMESTAMP;

-- 7. Section BSIT241 assigned to the First Teacher (tasks left empty for testing)
INSERT INTO "Section" (
  "id",
  "code",
  "name",
  "term",
  "teacherId",
  "leaderboardVisible",
  "digestThreshold",
  "digestEnabled",
  "createdAt",
  "updatedAt"
) VALUES (
  'sec_bsit_t2',
  'BSIT241',
  'Life and Works of Rizal (BSIT241)',
  'Term 2 AY 2026-2027',
  'usr_teacher_01',
  false,
  20,
  true,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
)
-- Conflict on "id" (not "code","term"): databases seeded by older versions of this
-- script already have 'sec_bsit_t2' with code 'BSIT', which would otherwise raise a
-- primary-key violation and abort the whole script on re-run.
ON CONFLICT ("id") DO UPDATE
SET
  "code" = EXCLUDED."code",
  "name" = EXCLUDED."name",
  "updatedAt" = CURRENT_TIMESTAMP;

-- 8. Enroll the demo student (jdelacruz@student.apc.edu.ph) into Section BSIT241
INSERT INTO "Enrollment" (
  "id",
  "studentId",
  "sectionId",
  "enrolledAt"
)
SELECT
  'enr_demo_bsit',
  u."id",
  s."id",
  CURRENT_TIMESTAMP
FROM "User" u
JOIN "Section" s ON s."code" = 'BSIT241' AND s."term" = 'Term 2 AY 2026-2027'
WHERE u."email" = 'jdelacruz@student.apc.edu.ph'
ON CONFLICT ("studentId", "sectionId") DO NOTHING;

-- 9. API permissions. The app's server key (SUPABASE_SECRET_KEY = service_role) gets
--    full access; the public API roles get none (anon = anyone holding the publishable
--    key, authenticated = any Supabase Auth user). RLS is on with no policies as a
--    second layer; service_role and the table owner (DATABASE_URL) bypass it.
--    Also: Authentication -> Sign In / Providers -> turn OFF "Allow new users to sign up".
GRANT USAGE ON SCHEMA public TO postgres, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO postgres, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO postgres, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO postgres, service_role;

ALTER TABLE "User" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Section" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SectionTeacher" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Enrollment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Quest" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Submission" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EmailDigestLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SystemSetting" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;

-- 10. Quick Verification Output (Last Name, First Name, Middle Name)
SELECT
  u."role",
  u."studentId",
  u."lastName",
  u."firstName",
  u."middleName",
  u."courseCode",
  u."email",
  s."code" AS "sectionCode"
FROM "User" u
LEFT JOIN "Section" s ON s."teacherId" = u."id"
  OR EXISTS (
    SELECT 1 FROM "Enrollment" e WHERE e."studentId" = u."id" AND e."sectionId" = s."id"
  )
ORDER BY u."role", u."lastName", u."firstName";
