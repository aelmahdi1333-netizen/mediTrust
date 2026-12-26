-- CreateEnum
CREATE TYPE "MembershipTier" AS ENUM ('NORMAL', 'GOLD', 'DIAMOND');

-- AlterTable User
ALTER TABLE "User" ADD COLUMN "membershipTier" "MembershipTier" NOT NULL DEFAULT 'NORMAL';

-- Safe backfill for existing users:
-- Only regular users with an active membership in an ACTIVE company are classified as GOLD.
-- No existing user is ever auto-assigned DIAMOND.
UPDATE "User" u
SET "membershipTier" = 'GOLD'
WHERE u."platformRole" = 'USER'
  AND EXISTS (
    SELECT 1
    FROM "Membership" m
    JOIN "Company" c ON c.id = m."companyId"
    WHERE m."userId" = u.id
      AND m."endedAt" IS NULL
      AND c.status = 'ACTIVE'
  );

-- AlterTable PlatformPolicy
ALTER TABLE "PlatformPolicy"
  ADD COLUMN "goldDailyDocumentLimit" INTEGER NOT NULL DEFAULT 10,
  ADD COLUMN "goldDailyQuestionLimit" INTEGER NOT NULL DEFAULT 10,
  ADD COLUMN "goldAiModelId" UUID,
  ADD COLUMN "diamondAiModelId" UUID;

ALTER TABLE "PlatformPolicy"
  ADD CONSTRAINT "PlatformPolicy_goldAiModelId_fkey"
    FOREIGN KEY ("goldAiModelId") REFERENCES "AiModel"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "PlatformPolicy_diamondAiModelId_fkey"
    FOREIGN KEY ("diamondAiModelId") REFERENCES "AiModel"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AlterTable Document
ALTER TABLE "Document"
  ADD COLUMN "resolvedModelId" UUID,
  ADD COLUMN "aiTier" "MembershipTier",
  ADD COLUMN "failureReason" TEXT;

ALTER TABLE "Document"
  ADD CONSTRAINT "Document_resolvedModelId_fkey"
    FOREIGN KEY ("resolvedModelId") REFERENCES "AiModel"("id") ON DELETE SET NULL ON UPDATE CASCADE;
