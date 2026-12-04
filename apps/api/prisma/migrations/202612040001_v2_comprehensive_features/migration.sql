-- 0. Add CALL_CENTER role to MembershipRole enum
ALTER TYPE "MembershipRole" ADD VALUE IF NOT EXISTS 'CALL_CENTER';

-- 1. PDF & MIME support for Document and DocumentShare
ALTER TABLE "Document" ADD COLUMN "mimeType" text NOT NULL DEFAULT 'image/jpeg';
ALTER TABLE "DocumentShare" ADD COLUMN "mimeType" text NOT NULL DEFAULT 'image/jpeg';
GRANT SELECT ("mimeType") ON "Document" TO medical_worker;
GRANT UPDATE ("mimeType") ON "Document" TO medical_runtime;

-- 2. Temporary 15-minute Clinic QR access pass for hospital doctors
CREATE TABLE "ClinicAccessPass" (
  id uuid PRIMARY KEY,
  "patientId" uuid NOT NULL REFERENCES "PatientProfile"(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  "tokenHash" text NOT NULL UNIQUE,
  "expiresAt" timestamptz(3) NOT NULL,
  "revokedAt" timestamptz(3),
  "usedAt" timestamptz(3),
  "usedByDoctorId" uuid REFERENCES "User"(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "ClinicAccessPass_patientId_createdAt_idx" ON "ClinicAccessPass" ("patientId", "createdAt");
GRANT SELECT, INSERT, UPDATE ("revokedAt", "usedAt", "usedByDoctorId") ON "ClinicAccessPass" TO medical_runtime;

-- 3. In-app notifications
CREATE TYPE "NotificationKind" AS ENUM ('DOCTOR_REPORT', 'SHARED_DOCUMENT', 'REVIEW_UPDATE', 'QUOTA_UPDATE', 'TASK_REMINDER', 'SYSTEM');
CREATE TABLE "Notification" (
  id uuid PRIMARY KEY,
  "userId" uuid NOT NULL REFERENCES "User"(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  kind "NotificationKind" NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  "readAt" timestamptz(3),
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT notification_title_length CHECK (char_length(title) BETWEEN 1 AND 180),
  CONSTRAINT notification_body_length CHECK (char_length(body) BETWEEN 1 AND 600)
);
CREATE INDEX "Notification_userId_createdAt_idx" ON "Notification" ("userId", "createdAt");
GRANT SELECT, INSERT, UPDATE ("readAt") ON "Notification" TO medical_runtime;

-- 4. Company Call Center & optional Doctor/Hospital prescription review requests
CREATE TYPE "ReviewTarget" AS ENUM ('CALL_CENTER', 'DOCTOR');
CREATE TYPE "ReviewRequestStatus" AS ENUM ('SUBMITTED', 'IN_REVIEW', 'VERIFIED', 'NEEDS_CLARIFICATION', 'REFERRED_TO_DOCTOR', 'CLOSED');
CREATE TABLE "PrescriptionReviewRequest" (
  id uuid PRIMARY KEY,
  "patientId" uuid NOT NULL REFERENCES "PatientProfile"(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  "companyId" uuid REFERENCES "Company"(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  "documentId" uuid,
  target "ReviewTarget" NOT NULL DEFAULT 'CALL_CENTER',
  "assignedDoctorId" uuid REFERENCES "User"(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  title text NOT NULL,
  "patientNotes" text,
  status "ReviewRequestStatus" NOT NULL DEFAULT 'SUBMITTED',
  "reviewerNote" text,
  "reviewedBy" uuid REFERENCES "User"(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  "reviewedByRole" text,
  "reviewedAt" timestamptz(3),
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT review_title_length CHECK (char_length(title) BETWEEN 2 AND 180)
);
CREATE INDEX "PrescriptionReviewRequest_patientId_createdAt_idx" ON "PrescriptionReviewRequest" ("patientId", "createdAt");
CREATE INDEX "PrescriptionReviewRequest_companyId_status_createdAt_idx" ON "PrescriptionReviewRequest" ("companyId", status, "createdAt");
CREATE INDEX "PrescriptionReviewRequest_target_status_createdAt_idx" ON "PrescriptionReviewRequest" (target, status, "createdAt");
GRANT SELECT, INSERT, UPDATE (target, "companyId", "assignedDoctorId", status, "reviewerNote", "reviewedBy", "reviewedByRole", "reviewedAt", "updatedAt") ON "PrescriptionReviewRequest" TO medical_runtime;

-- 5. Family dependents with optional independent emergency QR cards
CREATE TYPE "DependentRelation" AS ENUM ('SPOUSE', 'CHILD', 'PARENT', 'OTHER');
CREATE TABLE "FamilyDependent" (
  id uuid PRIMARY KEY,
  "patientId" uuid NOT NULL REFERENCES "PatientProfile"(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  "fullName" text NOT NULL,
  relation "DependentRelation" NOT NULL,
  "birthDate" date,
  "bloodType" text,
  allergies text,
  conditions text,
  medications text,
  "emergencyNotes" text,
  "tokenHash" text UNIQUE,
  "tokenEncrypted" text,
  "publishedAt" timestamptz(3),
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT dependent_name_length CHECK (char_length("fullName") BETWEEN 2 AND 120),
  CONSTRAINT dependent_token_pair CHECK (("tokenHash" IS NULL) = ("tokenEncrypted" IS NULL))
);
CREATE INDEX "FamilyDependent_patientId_createdAt_idx" ON "FamilyDependent" ("patientId", "createdAt");
ALTER TABLE "FamilyDependent" ENABLE ROW LEVEL SECURITY;
CREATE POLICY family_dependents_owner ON "FamilyDependent"
  FOR ALL TO medical_runtime
  USING ("patientId"::text = current_setting('medical.patient_id', true))
  WITH CHECK ("patientId"::text = current_setting('medical.patient_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "FamilyDependent" TO medical_runtime;

-- 6. Extend public emergency lookup function to also serve published dependent emergency QR cards
CREATE OR REPLACE FUNCTION public.lookup_emergency(link_hash text)
RETURNS TABLE (patient_id uuid, summary jsonb, published_at timestamp)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
  SELECT e."patientId", e.summary, e."publishedAt"
  FROM public."EmergencyProfile" AS e
  WHERE e."tokenHash" = link_hash AND length(link_hash) = 64
  UNION ALL
  SELECT
    d."patientId",
    jsonb_build_object(
      'name', d."fullName",
      'relation', d.relation::text,
      'bloodType', d."bloodType",
      'entries', (
        SELECT coalesce(jsonb_agg(item), '[]'::jsonb)
        FROM (
          SELECT jsonb_build_object('kind', 'ALLERGY', 'title', d.allergies, 'dose', null, 'source', 'DEPENDENT_PROFILE') AS item
          WHERE d.allergies IS NOT NULL AND char_length(trim(d.allergies)) > 0
          UNION ALL
          SELECT jsonb_build_object('kind', 'CONDITION', 'title', d.conditions, 'dose', null, 'source', 'DEPENDENT_PROFILE')
          WHERE d.conditions IS NOT NULL AND char_length(trim(d.conditions)) > 0
          UNION ALL
          SELECT jsonb_build_object('kind', 'MEDICATION', 'title', d.medications, 'dose', null, 'source', 'DEPENDENT_PROFILE')
          WHERE d.medications IS NOT NULL AND char_length(trim(d.medications)) > 0
        ) AS sub
      )
    ) AS summary,
    coalesce(d."publishedAt"::timestamp, d."updatedAt") AS published_at
  FROM public."FamilyDependent" AS d
  WHERE d."tokenHash" = link_hash AND length(link_hash) = 64
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.lookup_emergency(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lookup_emergency(text) TO medical_runtime;

-- 7. Operator read-only analytics RLS policies for aggregate dashboard metrics
CREATE POLICY documents_operator_analytics ON "Document" FOR SELECT TO medical_runtime
  USING (current_setting('medical.analytics_operator', true) = 'yes');
CREATE POLICY ai_questions_operator_analytics ON "AiQuestion" FOR SELECT TO medical_runtime
  USING (current_setting('medical.analytics_operator', true) = 'yes');
