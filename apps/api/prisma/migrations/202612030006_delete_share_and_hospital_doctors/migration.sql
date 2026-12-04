-- 1. Organization type (Company vs Hospital) & Doctor role
CREATE TYPE "CompanyType" AS ENUM ('COMPANY', 'HOSPITAL');
ALTER TABLE "Company" ADD COLUMN "type" "CompanyType" NOT NULL DEFAULT 'COMPANY';
GRANT INSERT ("type"), UPDATE ("type") ON "Company" TO medical_runtime;

ALTER TYPE "MembershipRole" ADD VALUE IF NOT EXISTS 'DOCTOR';

-- 2. Allow deleting own documents and retrying failed uploads cleanly under medical_runtime
GRANT DELETE ON "Document" TO medical_runtime;
GRANT UPDATE ("status", "attempts", "availableAt", "requestedProvider", "externalConsentAt", "draft", "provider", "version") ON "Document" TO medical_runtime;
GRANT UPDATE ("documentId") ON "MedicalEntry" TO medical_runtime;
GRANT UPDATE ("documentId") ON "AiQuestion" TO medical_runtime;

-- 3. Peer-to-peer document sharing (search user by name & send report/prescription)
CREATE TABLE "DocumentShare" (
  id uuid PRIMARY KEY,
  "senderUserId" uuid NOT NULL REFERENCES "User"(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  "recipientUserId" uuid NOT NULL REFERENCES "User"(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  kind "DocumentKind" NOT NULL,
  title text NOT NULL,
  "objectKey" text NOT NULL UNIQUE,
  sha256 text NOT NULL,
  draft jsonb,
  note text,
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "acceptedAt" timestamp(3),
  CONSTRAINT document_share_title_length CHECK (char_length(title) BETWEEN 1 AND 180),
  CONSTRAINT document_share_note_length CHECK (note IS NULL OR char_length(note) <= 500)
);
CREATE INDEX "DocumentShare_recipientUserId_createdAt_idx" ON "DocumentShare" ("recipientUserId", "createdAt");
CREATE INDEX "DocumentShare_senderUserId_createdAt_idx" ON "DocumentShare" ("senderUserId", "createdAt");
GRANT SELECT, INSERT, UPDATE ("acceptedAt"), DELETE ON "DocumentShare" TO medical_runtime;

-- 4. Hospital doctor submission log
CREATE TABLE "DoctorSubmission" (
  id uuid PRIMARY KEY,
  "doctorUserId" uuid NOT NULL REFERENCES "User"(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  "companyId" uuid NOT NULL REFERENCES "Company"(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  "patientUserId" uuid NOT NULL REFERENCES "User"(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  kind text NOT NULL,
  title text NOT NULL,
  "documentId" uuid,
  "entryId" uuid,
  note text,
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT doctor_submission_title_length CHECK (char_length(title) BETWEEN 1 AND 180),
  CONSTRAINT doctor_submission_note_length CHECK (note IS NULL OR char_length(note) <= 500)
);
CREATE INDEX "DoctorSubmission_doctorUserId_createdAt_idx" ON "DoctorSubmission" ("doctorUserId", "createdAt");
CREATE INDEX "DoctorSubmission_patientUserId_createdAt_idx" ON "DoctorSubmission" ("patientUserId", "createdAt");
CREATE INDEX "DoctorSubmission_companyId_createdAt_idx" ON "DoctorSubmission" ("companyId", "createdAt");
GRANT SELECT, INSERT ON "DoctorSubmission" TO medical_runtime;

-- 5. Upgrade retired gemini-2.5-flash default model rows to gemini-3.5-flash
UPDATE "AiModel"
SET "modelId" = 'gemini-3.5-flash', name = 'Google Gemini 3.5 Flash', "updatedAt" = CURRENT_TIMESTAMP
WHERE provider = 'gemini' AND "modelId" = 'gemini-2.5-flash';
