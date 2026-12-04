-- 1. Support kind for AI daily quota increase requests
ALTER TYPE "SupportKind" ADD VALUE IF NOT EXISTS 'QUOTA_INCREASE';

-- 2. Company join code for invite-only registration
ALTER TABLE "Company" ADD COLUMN "joinCode" text;

UPDATE "Company"
SET "joinCode" = 'MT-' || upper(substr(md5(id::text || clock_timestamp()::text || random()::text), 1, 4))
  || '-' || upper(substr(md5(random()::text || id::text), 5, 4))
WHERE "joinCode" IS NULL;

CREATE UNIQUE INDEX "Company_joinCode_key" ON "Company" ("joinCode");
GRANT INSERT ("joinCode"), UPDATE ("joinCode") ON "Company" TO medical_runtime;

-- 3. Distinguish free platform questions vs personal saved-key questions
ALTER TABLE "AiQuestion" ADD COLUMN "usedPersonalKey" boolean NOT NULL DEFAULT false;

-- 4. Per-user saved & encrypted AI model configuration (RLS scoped to patient_id)
CREATE TABLE "UserAiConfig" (
  "patientId" uuid PRIMARY KEY REFERENCES "PatientProfile"(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  "selectedModelId" uuid REFERENCES "AiModel"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "personalProvider" "OcrProvider",
  "personalModelId" text,
  "apiKeyEncrypted" text,
  "usePersonalKey" boolean NOT NULL DEFAULT false,
  "updatedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT user_ai_personal_provider_check CHECK (
    "personalProvider" IS NULL OR "personalProvider" IN ('openai', 'claude', 'gemini')
  ),
  CONSTRAINT user_ai_personal_model_length CHECK (
    "personalModelId" IS NULL OR char_length("personalModelId") BETWEEN 1 AND 200
  )
);

ALTER TABLE "UserAiConfig" ENABLE ROW LEVEL SECURITY;
CREATE POLICY user_ai_config_owner ON "UserAiConfig"
  FOR ALL TO medical_runtime
  USING ("patientId"::text = current_setting('medical.patient_id', true))
  WITH CHECK ("patientId"::text = current_setting('medical.patient_id', true));

GRANT SELECT, INSERT, UPDATE, DELETE ON "UserAiConfig" TO medical_runtime;
