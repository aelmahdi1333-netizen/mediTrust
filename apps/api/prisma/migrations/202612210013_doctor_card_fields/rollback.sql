BEGIN;
DO $$ BEGIN IF EXISTS (SELECT 1 FROM "DoctorProfile" WHERE qualifications IS NOT NULL OR "yearsOfExperience" IS NOT NULL) THEN RAISE EXCEPTION 'Refusing to discard doctor card details'; END IF; END $$;
CREATE OR REPLACE FUNCTION public.medical_write_doctor_profile(actor uuid, target uuid, input jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE uid uuid := (input->>'userId')::uuid; sid uuid := (input->>'specialtyId')::uuid;
BEGIN
 PERFORM public.medical_directory_operator(actor);
 PERFORM 1 FROM public."Membership" m JOIN public."Company" c ON c.id=m."companyId" JOIN public."User" u ON u.id=m."userId"
 WHERE m."userId"=uid AND m.role='DOCTOR' AND m."endedAt" IS NULL AND c.status='ACTIVE' AND u."disabledAt" IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'DOCTOR_NOT_FOUND' USING ERRCODE='22023'; END IF;
 IF sid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public."Specialty" WHERE id=sid AND active) THEN RAISE EXCEPTION 'Invalid specialty' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM public."DoctorProfile" WHERE id=target AND "userId"<>uid) THEN RAISE EXCEPTION 'Doctor identity cannot be reassigned' USING ERRCODE='22023'; END IF;
 INSERT INTO public."DoctorProfile" (id,"userId","specialtyId",title,"bioAr","bioEn",languages,active,"updatedAt")
 VALUES(target,uid,sid,input->>'title',input->>'bioAr',input->>'bioEn',ARRAY(SELECT jsonb_array_elements_text(input->'languages')),(input->>'active')::boolean,clock_timestamp())
 ON CONFLICT(id) DO UPDATE SET "specialtyId"=EXCLUDED."specialtyId",title=EXCLUDED.title,"bioAr"=EXCLUDED."bioAr","bioEn"=EXCLUDED."bioEn",languages=EXCLUDED.languages,active=EXCLUDED.active,"updatedAt"=clock_timestamp();
 INSERT INTO public."AuditEvent"(id,"actorId","resourceId",action) VALUES(gen_random_uuid(),actor,target,'medical.doctor_profile.saved');
 RETURN target;
END $$;
ALTER TABLE "DoctorProfile" DROP COLUMN qualifications, DROP COLUMN "yearsOfExperience";
COMMIT;
