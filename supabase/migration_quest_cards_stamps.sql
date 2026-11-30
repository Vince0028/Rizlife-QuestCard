-- ============================================================================
-- RizLife QuestCard: 10 Default Stamps, Multi-Quest Cards & Student Customization
-- Run in Supabase Dashboard -> SQL Editor -> New Query.
-- Safe to re-run multiple times (idempotent).
-- ============================================================================

-- 1. QuestCard table (1 default card per section + teacher/admin-created cards)
CREATE TABLE IF NOT EXISTS "QuestCard" (
    "id" TEXT NOT NULL,
    "sectionId" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT 'QUEST CARD',
    "subtitle" TEXT NOT NULL DEFAULT 'Life and Works of Rizal',
    "description" TEXT,
    "defaultStampId" TEXT NOT NULL DEFAULT 'rizal-piso',
    "themePreset" TEXT NOT NULL DEFAULT 'heritage-parchment',
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "QuestCard_pkey" PRIMARY KEY ("id")
);

-- 2. StudentQuestCardCustomization table (per-student, per-card visual styling only)
CREATE TABLE IF NOT EXISTS "StudentQuestCardCustomization" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "questCardId" TEXT NOT NULL,
    "themePreset" TEXT NOT NULL DEFAULT 'heritage-parchment',
    "outerBgColor" TEXT NOT NULL DEFAULT '#DFCFAF',
    "surfaceBgColor" TEXT NOT NULL DEFAULT '#F7F1E2',
    "accentColor" TEXT NOT NULL DEFAULT '#16192C',
    "borderStyle" TEXT NOT NULL DEFAULT 'solid',
    "bannerStyle" TEXT NOT NULL DEFAULT 'vintage-collage',
    "showWatermark" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StudentQuestCardCustomization_pkey" PRIMARY KEY ("id")
);

-- 3. Add optional questCardId to Quest and stampId to Submission
ALTER TABLE "Quest" ADD COLUMN IF NOT EXISTS "questCardId" TEXT;
ALTER TABLE "Submission" ADD COLUMN IF NOT EXISTS "stampId" TEXT;

-- 4. Indexes & Unique Constraints
CREATE INDEX IF NOT EXISTS "QuestCard_sectionId_idx" ON "QuestCard"("sectionId");
CREATE UNIQUE INDEX IF NOT EXISTS "StudentQuestCardCustomization_studentId_questCardId_key"
  ON "StudentQuestCardCustomization"("studentId", "questCardId");
CREATE INDEX IF NOT EXISTS "StudentQuestCardCustomization_questCardId_idx"
  ON "StudentQuestCardCustomization"("questCardId");
CREATE INDEX IF NOT EXISTS "Quest_questCardId_idx" ON "Quest"("questCardId");

-- 5. Foreign Keys
DO $$ BEGIN
  ALTER TABLE "QuestCard" ADD CONSTRAINT "QuestCard_sectionId_fkey"
    FOREIGN KEY ("sectionId") REFERENCES "Section"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "StudentQuestCardCustomization" ADD CONSTRAINT "StudentQuestCardCustomization_studentId_fkey"
    FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "StudentQuestCardCustomization" ADD CONSTRAINT "StudentQuestCardCustomization_questCardId_fkey"
    FOREIGN KEY ("questCardId") REFERENCES "QuestCard"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "Quest" ADD CONSTRAINT "Quest_questCardId_fkey"
    FOREIGN KEY ("questCardId") REFERENCES "QuestCard"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 6. Seed exactly 1 default QuestCard for every existing Section that lacks one
INSERT INTO "QuestCard" (
  "id", "sectionId", "title", "subtitle", "description",
  "defaultStampId", "themePreset", "isDefault", "createdAt", "updatedAt"
)
SELECT
  'qc_default_' || s."id",
  s."id",
  'QUEST CARD',
  'Life and Works of Rizal',
  'Default course Quest Card for tracking Rizal tasks and stamps.',
  'rizal-piso',
  'heritage-parchment',
  true,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "Section" s
WHERE NOT EXISTS (
  SELECT 1 FROM "QuestCard" qc WHERE qc."sectionId" = s."id" AND qc."isDefault" = true
)
ON CONFLICT ("id") DO NOTHING;

-- 7. Permissions & Row Level Security
GRANT ALL ON TABLE "QuestCard" TO postgres, service_role;
GRANT ALL ON TABLE "StudentQuestCardCustomization" TO postgres, service_role;

ALTER TABLE "QuestCard" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StudentQuestCardCustomization" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "QuestCard" FROM anon;
REVOKE ALL ON TABLE "StudentQuestCardCustomization" FROM anon;

-- Allow authenticated students to read/update only their own visual customization rows
DROP POLICY IF EXISTS "student_read_own_card_customization" ON "StudentQuestCardCustomization";
CREATE POLICY "student_read_own_card_customization"
  ON "StudentQuestCardCustomization"
  FOR SELECT
  TO authenticated
  USING (auth.uid()::text = "studentId");

DROP POLICY IF EXISTS "student_insert_own_card_customization" ON "StudentQuestCardCustomization";
CREATE POLICY "student_insert_own_card_customization"
  ON "StudentQuestCardCustomization"
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid()::text = "studentId");

DROP POLICY IF EXISTS "student_update_own_card_customization" ON "StudentQuestCardCustomization";
CREATE POLICY "student_update_own_card_customization"
  ON "StudentQuestCardCustomization"
  FOR UPDATE
  TO authenticated
  USING (auth.uid()::text = "studentId")
  WITH CHECK (auth.uid()::text = "studentId");

DROP POLICY IF EXISTS "student_delete_own_card_customization" ON "StudentQuestCardCustomization";
CREATE POLICY "student_delete_own_card_customization"
  ON "StudentQuestCardCustomization"
  FOR DELETE
  TO authenticated
  USING (auth.uid()::text = "studentId");

-- 8. Verification
SELECT "id", "sectionId", "title", "defaultStampId", "isDefault" FROM "QuestCard" ORDER BY "createdAt";
