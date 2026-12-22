BEGIN;
ALTER TABLE public."MedicalEntry" DROP COLUMN "dependentId";
-- Revoked public QR credentials are deliberately not restored.
COMMIT;
