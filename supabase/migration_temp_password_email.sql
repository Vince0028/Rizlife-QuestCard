-- RizLife QuestCard: Track temporary password email dispatch timestamp
-- Safe to run multiple times (idempotent).

ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "tempPasswordSentAt" TIMESTAMP(3);

GRANT ALL ON TABLE "User" TO postgres, service_role;
