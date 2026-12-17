-- D7: Persist explicit account activation timestamp on User so standalone individual activation survives reload and sets isGuest = false.
-- Reversible: ALTER TABLE "User" DROP COLUMN "activatedAt";

ALTER TABLE "User" ADD COLUMN "activatedAt" TIMESTAMPTZ(3);

UPDATE "User" u
SET "activatedAt" = u."createdAt"
WHERE u."activatedAt" IS NULL
  AND (
    u."platformRole" = 'OPERATOR'
    OR EXISTS (
      SELECT 1 FROM "Membership" m
      WHERE m."userId" = u."id" AND m."endedAt" IS NULL
    )
  );

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'medical_runtime') THEN
    GRANT INSERT ("activatedAt"), UPDATE ("activatedAt") ON TABLE "User" TO medical_runtime;
  END IF;
END
$$;
