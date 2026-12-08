-- Make patient ClinicAccessPass QR codes permanent (nullable expiresAt) and retrievable (tokenEncrypted)
ALTER TABLE "ClinicAccessPass"
  ADD COLUMN IF NOT EXISTS "tokenEncrypted" text,
  ALTER COLUMN "expiresAt" DROP NOT NULL;

GRANT SELECT, INSERT, UPDATE ("revokedAt", "usedAt", "usedByDoctorId", "expiresAt", "tokenEncrypted")
  ON "ClinicAccessPass" TO medical_runtime;
