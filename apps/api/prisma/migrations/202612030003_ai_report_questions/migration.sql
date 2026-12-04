ALTER TABLE "User" ADD COLUMN "dailyQuestionLimit" integer;
ALTER TABLE "User" ADD CONSTRAINT user_daily_question_limit_check
  CHECK ("dailyQuestionLimit" IS NULL OR "dailyQuestionLimit" BETWEEN 0 AND 1000);
GRANT INSERT ("dailyQuestionLimit"), UPDATE ("dailyQuestionLimit") ON "User" TO medical_runtime;

ALTER TABLE "PlatformPolicy" ADD COLUMN "defaultDailyQuestionLimit" integer NOT NULL DEFAULT 5;
ALTER TABLE "PlatformPolicy" ADD CONSTRAINT platform_policy_question_limit_check
  CHECK ("defaultDailyQuestionLimit" BETWEEN 0 AND 1000);

CREATE TABLE "AiQuestion" (
  id uuid PRIMARY KEY,
  "patientId" uuid NOT NULL REFERENCES "PatientProfile"(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  "documentId" uuid,
  question text NOT NULL,
  answer text NOT NULL,
  model text NOT NULL,
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT ai_question_length CHECK (char_length(question) BETWEEN 1 AND 1000)
);

CREATE INDEX "AiQuestion_patientId_createdAt_idx" ON "AiQuestion" ("patientId", "createdAt");

ALTER TABLE "AiQuestion" ENABLE ROW LEVEL SECURITY;
CREATE POLICY ai_questions_owner ON "AiQuestion"
  FOR ALL TO medical_runtime
  USING ("patientId"::text = current_setting('medical.patient_id', true))
  WITH CHECK ("patientId"::text = current_setting('medical.patient_id', true));

GRANT SELECT, INSERT ON "AiQuestion" TO medical_runtime;

-- Seed default Gemini model so it is ready in Admin -> Models
INSERT INTO "AiModel" (id, name, target, provider, "modelId", enabled, "isDefault")
SELECT '11111111-1111-4111-8111-111111111111'::uuid, 'Google Gemini Flash', 'SERVER_OCR', 'gemini', 'gemini-2.5-flash', true, true
WHERE NOT EXISTS (
  SELECT 1 FROM "AiModel" WHERE target = 'SERVER_OCR' AND provider = 'gemini'
);
