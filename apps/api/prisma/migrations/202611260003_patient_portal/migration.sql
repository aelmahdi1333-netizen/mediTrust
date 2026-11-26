CREATE TYPE "EntryKind" AS ENUM ('ALLERGY', 'CONDITION', 'MEDICATION', 'LAB_RESULT');
CREATE TYPE "DocumentKind" AS ENUM ('PRESCRIPTION', 'LAB_REPORT');
CREATE TYPE "DocumentStatus" AS ENUM ('QUEUED', 'PROCESSING', 'REVIEW', 'APPROVED', 'REJECTED', 'FAILED');

CREATE TABLE "Document" (
  id uuid PRIMARY KEY,
  "patientId" uuid NOT NULL REFERENCES "PatientProfile"(id) ON UPDATE CASCADE,
  kind "DocumentKind" NOT NULL,
  status "DocumentStatus" NOT NULL DEFAULT 'QUEUED',
  "objectKey" text NOT NULL UNIQUE,
  sha256 text NOT NULL,
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  attempts integer NOT NULL DEFAULT 0,
  "availableAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "leaseId" uuid,
  "leaseUntil" timestamp(3),
  draft jsonb,
  provider text,
  version integer NOT NULL DEFAULT 0,
  UNIQUE ("patientId", kind, sha256),
  UNIQUE (id, "patientId")
);
CREATE INDEX "Document_status_availableAt_idx" ON "Document"(status, "availableAt");
CREATE INDEX "Document_patientId_createdAt_id_idx" ON "Document"("patientId", "createdAt", id);

CREATE TABLE "MedicalEntry" (
  id uuid PRIMARY KEY,
  "patientId" uuid NOT NULL REFERENCES "PatientProfile"(id) ON UPDATE CASCADE,
  kind "EntryKind" NOT NULL,
  title text NOT NULL,
  details jsonb NOT NULL,
  "occurredOn" date,
  "documentId" uuid,
  "reviewedBy" uuid NOT NULL,
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("documentId", "patientId") REFERENCES "Document"(id, "patientId") ON UPDATE CASCADE
);
CREATE INDEX "MedicalEntry_patientId_createdAt_id_idx" ON "MedicalEntry"("patientId", "createdAt", id);

CREATE TABLE "EmergencyProfile" (
  "patientId" uuid PRIMARY KEY REFERENCES "PatientProfile"(id) ON UPDATE CASCADE,
  summary jsonb NOT NULL,
  "publishedAt" timestamp(3) NOT NULL,
  "tokenHash" text UNIQUE,
  "tokenEncrypted" text,
  CHECK (("tokenHash" IS NULL) = ("tokenEncrypted" IS NULL))
);

ALTER TABLE "MedicalEntry" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Document" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EmergencyProfile" ENABLE ROW LEVEL SECURITY;

CREATE POLICY entries_owner ON "MedicalEntry" TO medical_runtime
  USING ("patientId"::text = current_setting('medical.patient_id', true));
CREATE POLICY documents_owner ON "Document" TO medical_runtime
  USING ("patientId"::text = current_setting('medical.patient_id', true));
CREATE POLICY emergency_owner ON "EmergencyProfile" TO medical_runtime
  USING ("patientId"::text = current_setting('medical.patient_id', true));
CREATE POLICY documents_worker ON "Document" TO medical_worker USING (true);

GRANT SELECT, INSERT ON "MedicalEntry" TO medical_runtime;
GRANT SELECT, INSERT, UPDATE (status, version) ON "Document" TO medical_runtime;
GRANT SELECT, INSERT, UPDATE ON "EmergencyProfile" TO medical_runtime;
GRANT USAGE ON SCHEMA public TO medical_worker;
GRANT SELECT, UPDATE (status, attempts, "availableAt", "leaseId", "leaseUntil", draft, provider, version) ON "Document" TO medical_worker;

-- Access to public summaries is only through this exact hash lookup with an allowlisted response.
CREATE FUNCTION public.lookup_emergency(link_hash text)
RETURNS TABLE (patient_id uuid, summary jsonb, published_at timestamp)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
  SELECT e."patientId", e.summary, e."publishedAt"
  FROM public."EmergencyProfile" AS e
  WHERE e."tokenHash" = link_hash AND length(link_hash) = 64;
$$;
REVOKE ALL ON FUNCTION public.lookup_emergency(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lookup_emergency(text) TO medical_runtime;
