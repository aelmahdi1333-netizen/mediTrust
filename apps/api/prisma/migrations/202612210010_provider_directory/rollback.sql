-- Roll back empty directory structure; never discard populated records without a data migration.
BEGIN;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM "Provider") OR EXISTS (SELECT 1 FROM "Specialty") OR EXISTS (SELECT 1 FROM "DoctorProfile") THEN
  RAISE EXCEPTION 'Provider directory contains data; archive or migrate before rollback';
 END IF;
END $$;
DROP FUNCTION public.medical_set_directory_photo(uuid,uuid,text,text),public.medical_write_doctor_profile(uuid,uuid,jsonb),public.medical_write_specialty(uuid,uuid,jsonb),public.medical_write_provider(uuid,uuid,jsonb),public.medical_directory_operator(uuid);
DROP TABLE "DoctorProfile","ProviderSpecialty","Specialty","Provider";
DROP TYPE "ProviderType";
COMMIT;
