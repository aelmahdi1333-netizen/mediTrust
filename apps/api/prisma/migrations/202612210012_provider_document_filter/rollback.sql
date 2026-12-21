-- Remove the new filters only when none of the documents have associated provider/dependent data.
BEGIN;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM "Document" WHERE "providerId" IS NOT NULL OR "dependentId" IS NOT NULL) THEN
  RAISE EXCEPTION 'Document associations exist; archive or migrate before rollback';
 END IF;
END $$;
ALTER TABLE "Document" DROP COLUMN "dependentId", DROP COLUMN "providerId";
COMMIT;
