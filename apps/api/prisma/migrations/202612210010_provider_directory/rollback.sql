-- Roll back empty directory structure; never discard populated records without a data migration.
BEGIN;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM "Provider") OR EXISTS (SELECT 1 FROM "Specialty") OR EXISTS (SELECT 1 FROM "DoctorProfile") THEN
  RAISE EXCEPTION 'Provider directory contains data; archive or migrate before rollback';
 END IF;
END $$;
DROP TABLE "DoctorProfile","ProviderSpecialty","Specialty","Provider";
DROP TYPE "ProviderType";
COMMIT;
