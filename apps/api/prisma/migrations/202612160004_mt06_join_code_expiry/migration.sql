-- MT-06: Add joinCodeExpiresAt and joinCodeRotatedAt on Company for expiring & auditable join codes.
-- Reversible: ALTER TABLE "Company" DROP COLUMN "joinCodeExpiresAt", DROP COLUMN "joinCodeRotatedAt";
ALTER TABLE "Company" ADD COLUMN "joinCodeExpiresAt" TIMESTAMPTZ(3);
ALTER TABLE "Company" ADD COLUMN "joinCodeRotatedAt" TIMESTAMPTZ(3);
