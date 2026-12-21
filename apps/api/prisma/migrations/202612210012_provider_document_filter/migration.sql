-- Add provider and dependent filters without changing the existing document ownership policy or inserting data.
-- Reverse via rollback.sql before rolling back appointments and directory.
BEGIN;
ALTER TABLE "Document" ADD COLUMN "providerId" uuid REFERENCES "Provider"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 ADD COLUMN "dependentId" uuid,
 ADD CONSTRAINT "Document_dependentId_patientId_fkey" FOREIGN KEY ("dependentId","patientId") REFERENCES "FamilyDependent"(id,"patientId") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "Document_patientId_providerId_createdAt_id_idx" ON "Document"("patientId","providerId","createdAt",id);
CREATE INDEX "Document_patientId_dependentId_createdAt_id_idx" ON "Document"("patientId","dependentId","createdAt",id);
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='medical_runtime') THEN
  GRANT SELECT ("providerId","dependentId"), INSERT ("providerId","dependentId") ON "Document" TO medical_runtime;
 END IF;
END $$;
COMMIT;
