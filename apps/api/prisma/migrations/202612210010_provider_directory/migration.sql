-- Add provider and doctor directory, without records. Reverse via rollback.sql after appointments/document filter are removed.
BEGIN;
CREATE TYPE "ProviderType" AS ENUM ('HOSPITAL','CLINIC','LAB','RADIOLOGY');
CREATE TABLE "Provider" (
 id uuid PRIMARY KEY, "companyId" uuid NOT NULL UNIQUE REFERENCES "Company"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 name text NOT NULL, type "ProviderType" NOT NULL, area text NOT NULL, "addressLine" text NOT NULL, city text NOT NULL,
 phone text, "emergencyPhone" text, "open24Hours" boolean NOT NULL DEFAULT false, "photoObjectKey" text, active boolean NOT NULL DEFAULT true,
 "createdAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" timestamptz(3) NOT NULL
);
CREATE INDEX "Provider_active_name_id_idx" ON "Provider"(active,name,id);
CREATE INDEX "Provider_active_area_name_id_idx" ON "Provider"(active,area,name,id);
CREATE INDEX "Provider_active_type_name_id_idx" ON "Provider"(active,type,name,id);
CREATE TABLE "Specialty" (
 id uuid PRIMARY KEY, code text NOT NULL UNIQUE, "nameAr" text NOT NULL, "nameEn" text NOT NULL,
 "sortOrder" integer NOT NULL DEFAULT 0, active boolean NOT NULL DEFAULT true
);
CREATE INDEX "Specialty_active_sortOrder_nameAr_id_idx" ON "Specialty"(active,"sortOrder","nameAr",id);
CREATE TABLE "ProviderSpecialty" (
 "providerId" uuid NOT NULL REFERENCES "Provider"(id) ON DELETE CASCADE ON UPDATE CASCADE,
 "specialtyId" uuid NOT NULL REFERENCES "Specialty"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 PRIMARY KEY ("providerId","specialtyId")
);
CREATE INDEX "ProviderSpecialty_specialtyId_providerId_idx" ON "ProviderSpecialty"("specialtyId","providerId");
CREATE TABLE "DoctorProfile" (
 id uuid PRIMARY KEY, "userId" uuid NOT NULL UNIQUE REFERENCES "User"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "specialtyId" uuid REFERENCES "Specialty"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 title text, "bioAr" text, "bioEn" text, languages text[] NOT NULL DEFAULT ARRAY[]::text[],
 "photoObjectKey" text, active boolean NOT NULL DEFAULT true,
 "createdAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" timestamptz(3) NOT NULL
);
CREATE INDEX "DoctorProfile_active_specialtyId_userId_idx" ON "DoctorProfile"(active,"specialtyId","userId");
DO $$
BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'medical_runtime') THEN
  GRANT SELECT ON "Provider","Specialty","ProviderSpecialty","DoctorProfile" TO medical_runtime;
 END IF;
END $$;

CREATE FUNCTION public.medical_directory_operator(actor uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 PERFORM 1 FROM public."User" WHERE id=actor AND "platformRole"='OPERATOR' AND "disabledAt" IS NULL AND "activatedAt" IS NOT NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Operator required' USING ERRCODE='42501'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.medical_directory_operator(uuid) FROM PUBLIC;

CREATE FUNCTION public.medical_write_provider(actor uuid, target uuid, input jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE company_id uuid := (input->>'companyId')::uuid; sid uuid; changed uuid;
BEGIN
 PERFORM public.medical_directory_operator(actor);
 PERFORM 1 FROM public."Company" WHERE id=company_id AND status='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'PROVIDER_NOT_ACTIVE' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM public."Provider" WHERE id=target AND "companyId"<>company_id) THEN
  RAISE EXCEPTION 'Provider company cannot be reassigned' USING ERRCODE='22023';
 END IF;
 INSERT INTO public."Provider" (id,"companyId",name,type,area,"addressLine",city,phone,"emergencyPhone","open24Hours",active,"updatedAt")
 VALUES(target,company_id,input->>'name',(input->>'type')::public."ProviderType",input->>'area',input->>'addressLine',input->>'city',input->>'phone',input->>'emergencyPhone',(input->>'open24Hours')::boolean,(input->>'active')::boolean,clock_timestamp())
 ON CONFLICT(id) DO UPDATE SET name=EXCLUDED.name,type=EXCLUDED.type,area=EXCLUDED.area,"addressLine"=EXCLUDED."addressLine",city=EXCLUDED.city,phone=EXCLUDED.phone,"emergencyPhone"=EXCLUDED."emergencyPhone","open24Hours"=EXCLUDED."open24Hours",active=EXCLUDED.active,"updatedAt"=clock_timestamp()
 RETURNING id INTO changed;
 DELETE FROM public."ProviderSpecialty" WHERE "providerId"=target;
 FOR sid IN SELECT value::uuid FROM jsonb_array_elements_text(input->'specialtyIds') LOOP
  PERFORM 1 FROM public."Specialty" WHERE id=sid AND active;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invalid specialty' USING ERRCODE='22023'; END IF;
  INSERT INTO public."ProviderSpecialty" ("providerId","specialtyId") VALUES(target,sid);
 END LOOP;
 INSERT INTO public."AuditEvent" (id,"actorId","companyId","resourceId",action) VALUES(gen_random_uuid(),actor,company_id,target,'medical.provider.saved');
 RETURN changed;
END $$;
REVOKE ALL ON FUNCTION public.medical_write_provider(uuid,uuid,jsonb) FROM PUBLIC;

CREATE FUNCTION public.medical_write_specialty(actor uuid, target uuid, input jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 PERFORM public.medical_directory_operator(actor);
 INSERT INTO public."Specialty" (id,code,"nameAr","nameEn","sortOrder",active)
 VALUES(target,input->>'code',input->>'nameAr',input->>'nameEn',(input->>'sortOrder')::int,(input->>'active')::boolean)
 ON CONFLICT(id) DO UPDATE SET code=EXCLUDED.code,"nameAr"=EXCLUDED."nameAr","nameEn"=EXCLUDED."nameEn","sortOrder"=EXCLUDED."sortOrder",active=EXCLUDED.active;
 INSERT INTO public."AuditEvent" (id,"actorId","resourceId",action) VALUES(gen_random_uuid(),actor,target,'medical.specialty.saved');
 RETURN target;
END $$;
REVOKE ALL ON FUNCTION public.medical_write_specialty(uuid,uuid,jsonb) FROM PUBLIC;

CREATE FUNCTION public.medical_write_doctor_profile(actor uuid, target uuid, input jsonb) RETURNS uuid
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
REVOKE ALL ON FUNCTION public.medical_write_doctor_profile(uuid,uuid,jsonb) FROM PUBLIC;

CREATE FUNCTION public.medical_set_directory_photo(actor uuid, target uuid, kind text, object_key text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 PERFORM public.medical_directory_operator(actor);
 IF object_key !~ ('^directory/'||target::text||'/[0-9a-f]{64}[.]jpg$') THEN RAISE EXCEPTION 'Invalid directory photo' USING ERRCODE='22023'; END IF;
 IF kind='provider' THEN
  UPDATE public."Provider" SET "photoObjectKey"=object_key,"updatedAt"=clock_timestamp() WHERE id=target;
 ELSIF kind='doctor' THEN
  UPDATE public."DoctorProfile" SET "photoObjectKey"=object_key,"updatedAt"=clock_timestamp() WHERE id=target;
 ELSE RAISE EXCEPTION 'Invalid directory type' USING ERRCODE='22023';
 END IF;
 IF NOT FOUND THEN RAISE EXCEPTION 'Not found' USING ERRCODE='22023'; END IF;
 INSERT INTO public."AuditEvent"(id,"actorId","resourceId",action) VALUES(gen_random_uuid(),actor,target,'medical.directory_photo.saved');
 RETURN target;
END $$;
REVOKE ALL ON FUNCTION public.medical_set_directory_photo(uuid,uuid,text,text) FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='medical_runtime') THEN
  GRANT EXECUTE ON FUNCTION public.medical_write_provider(uuid,uuid,jsonb),public.medical_write_specialty(uuid,uuid,jsonb),public.medical_write_doctor_profile(uuid,uuid,jsonb),public.medical_set_directory_photo(uuid,uuid,text,text) TO medical_runtime;
 END IF;
END $$;
COMMIT;
