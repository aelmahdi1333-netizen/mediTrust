-- Apply the constraints under the migration role, including on concurrent writes.
CREATE UNIQUE INDEX "Membership_one_active_member_per_user"
  ON "Membership" ("userId") WHERE "role" = 'MEMBER' AND "endedAt" IS NULL;

CREATE UNIQUE INDEX "Membership_one_active_admin_per_company_user"
  ON "Membership" ("companyId", "userId") WHERE "role" = 'ADMIN' AND "endedAt" IS NULL;

CREATE UNIQUE INDEX "Invitation_one_current_per_email_and_role"
  ON "Invitation" ("companyId", "email", "role") WHERE "consumedAt" IS NULL AND "revokedAt" IS NULL;

GRANT USAGE ON SCHEMA public TO medical_runtime;
GRANT SELECT, INSERT (id, subject, email) ON "User" TO medical_runtime;
GRANT SELECT, INSERT (id, "userId", "createdAt") ON "PatientProfile" TO medical_runtime;
GRANT SELECT, INSERT (id, name, "requesterId", status, "createdAt"), UPDATE (status, "activatedAt") ON "Company" TO medical_runtime;
GRANT SELECT, INSERT (id, "companyId", "userId", role, "joinedAt"), UPDATE ("endedAt") ON "Membership" TO medical_runtime;
GRANT SELECT, INSERT (id, "companyId", email, role, "tokenHash", "expiresAt", "createdAt"), UPDATE ("consumedAt", "revokedAt") ON "Invitation" TO medical_runtime;
GRANT SELECT, INSERT ON "AuditEvent" TO medical_runtime;
