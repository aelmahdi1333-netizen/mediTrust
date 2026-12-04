ALTER TABLE "User" ADD COLUMN "dailyDocumentLimit" integer;
ALTER TABLE "User" ADD CONSTRAINT user_daily_document_limit_check
  CHECK ("dailyDocumentLimit" IS NULL OR "dailyDocumentLimit" BETWEEN 0 AND 1000);
GRANT UPDATE ("dailyDocumentLimit") ON "User" TO medical_runtime;

CREATE TABLE "PlatformPolicy" (
  id integer PRIMARY KEY DEFAULT 1,
  "defaultDailyDocumentLimit" integer NOT NULL DEFAULT 5,
  "updatedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT platform_policy_singleton CHECK (id = 1),
  CONSTRAINT platform_policy_limit_check CHECK ("defaultDailyDocumentLimit" BETWEEN 0 AND 1000)
);

INSERT INTO "PlatformPolicy" (id, "defaultDailyDocumentLimit") VALUES (1, 5) ON CONFLICT DO NOTHING;
GRANT SELECT, INSERT, UPDATE ON "PlatformPolicy" TO medical_runtime;
