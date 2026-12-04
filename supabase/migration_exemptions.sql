-- ============================================================================
-- RizLife QuestCard: Exempt students & Auto Stamp
-- Run in Supabase Dashboard -> SQL Editor -> New Query.
-- Safe to re-run multiple times (idempotent).
--
-- Enrollment."isExempt"       teacher marked the student exempt (e.g. System Project track)
-- Quest."exemptForMarked"     task is exempt for marked students
-- Submission."exempted"       stamp created by Auto Stamp (no link; not used for speed rank)
-- ============================================================================

ALTER TABLE "Enrollment" ADD COLUMN IF NOT EXISTS "isExempt" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Quest" ADD COLUMN IF NOT EXISTS "exemptForMarked" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Submission" ADD COLUMN IF NOT EXISTS "exempted" BOOLEAN NOT NULL DEFAULT false;
