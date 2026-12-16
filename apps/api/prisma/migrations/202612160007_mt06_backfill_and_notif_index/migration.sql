-- MT-06 & Schema Hygiene:
-- 1. Backfill joinCodeExpiresAt (30 days from migration) for any existing Company rows that have a joinCode without an expiry.
-- 2. Drop the superseded Notification_userId_readAt_createdAt_idx index (replaced by Notification_userId_audience_readAt_createdAt_idx in 202612160003).
-- NOTE on prior enum migrations: PostgreSQL ALTER TYPE "DocumentStatus" ADD VALUE ('NEEDS_TYPE_CONFIRMATION' in 202612160001 and 'NEEDS_INFO' in 202612160002) are one-way in practice because PostgreSQL does not support DROP VALUE on an existing enum without recreating the type.
-- Reversible for this migration:
--   CREATE INDEX IF NOT EXISTS "Notification_userId_readAt_createdAt_idx" ON "Notification"("userId", "readAt", "createdAt");

UPDATE "Company"
SET "joinCodeExpiresAt" = NOW() + INTERVAL '30 days'
WHERE "joinCode" IS NOT NULL AND "joinCodeExpiresAt" IS NULL;

DROP INDEX IF EXISTS "Notification_userId_readAt_createdAt_idx";
