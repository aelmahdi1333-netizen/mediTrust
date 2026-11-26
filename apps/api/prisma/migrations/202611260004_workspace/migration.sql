ALTER TABLE "Company" ADD COLUMN "portalLabel" text, ADD COLUMN "supportEmail" text, ADD COLUMN "accentColor" text;
ALTER TABLE "Company" ADD CONSTRAINT "Company_accentColor_hex" CHECK ("accentColor" IS NULL OR "accentColor" ~ '^#[0-9A-Fa-f]{6}$');
GRANT UPDATE ("portalLabel", "supportEmail", "accentColor") ON "Company" TO medical_runtime;

CREATE TYPE "TaskKind" AS ENUM ('APPOINTMENT', 'FOLLOW_UP', 'DOCUMENT', 'OTHER');
CREATE TABLE "PersonalTask" (
  id uuid PRIMARY KEY,
  "patientId" uuid NOT NULL REFERENCES "PatientProfile"(id) ON UPDATE CASCADE,
  kind "TaskKind" NOT NULL,
  title text NOT NULL,
  "dueAt" timestamptz(3) NOT NULL,
  "completedAt" timestamptz(3),
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "PersonalTask_patientId_dueAt_id_idx" ON "PersonalTask"("patientId", "dueAt", id);
ALTER TABLE "PersonalTask" ENABLE ROW LEVEL SECURITY;
CREATE POLICY personal_tasks_owner ON "PersonalTask" TO medical_runtime
  USING ("patientId"::text = current_setting('medical.patient_id', true));
GRANT SELECT, INSERT, UPDATE ("completedAt") ON "PersonalTask" TO medical_runtime;
CREATE INDEX "AuditEvent_actorId_createdAt_idx" ON "AuditEvent"("actorId", "createdAt");
CREATE INDEX "AuditEvent_action_resourceId_createdAt_idx" ON "AuditEvent"(action, "resourceId", "createdAt");
