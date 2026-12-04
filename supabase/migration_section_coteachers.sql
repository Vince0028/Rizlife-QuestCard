-- ============================================================================
-- RizLife QuestCard: Co-teachers (multiple teachers per section)
-- Run in Supabase Dashboard -> SQL Editor -> New Query.
-- Safe to re-run multiple times (idempotent).
--
-- Section."teacherId" stays the primary teacher (receives the email digest).
-- "SectionTeacher" lists additional co-teachers with the same section access.
-- ============================================================================

CREATE TABLE IF NOT EXISTS "SectionTeacher" (
    "id" TEXT NOT NULL,
    "sectionId" TEXT NOT NULL,
    "teacherId" TEXT NOT NULL,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SectionTeacher_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "SectionTeacher_sectionId_teacherId_key"
  ON "SectionTeacher"("sectionId", "teacherId");
CREATE INDEX IF NOT EXISTS "SectionTeacher_teacherId_idx" ON "SectionTeacher"("teacherId");

DO $$ BEGIN
  ALTER TABLE "SectionTeacher" ADD CONSTRAINT "SectionTeacher_sectionId_fkey"
    FOREIGN KEY ("sectionId") REFERENCES "Section"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "SectionTeacher" ADD CONSTRAINT "SectionTeacher_teacherId_fkey"
    FOREIGN KEY ("teacherId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

GRANT ALL ON "SectionTeacher" TO postgres, service_role;
REVOKE ALL ON "SectionTeacher" FROM anon, authenticated;
ALTER TABLE "SectionTeacher" ENABLE ROW LEVEL SECURITY;
