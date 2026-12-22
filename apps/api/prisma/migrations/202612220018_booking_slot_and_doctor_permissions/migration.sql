BEGIN;
ALTER TABLE public."AvailabilitySlot" ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='medical_runtime') THEN
  CREATE POLICY availability_directory_read ON public."AvailabilitySlot" FOR SELECT TO medical_runtime USING (true);
  CREATE POLICY availability_owned_booking_update ON public."AvailabilitySlot" FOR UPDATE TO medical_runtime
  USING (status IN ('OPEN','BOOKED') AND EXISTS (SELECT 1 FROM public."Appointment" a WHERE a."slotId"="AvailabilitySlot".id AND a.status='CONFIRMED' AND a."patientId"::text=current_setting('medical.patient_id',true)))
  WITH CHECK (status IN ('OPEN','BOOKED') AND EXISTS (SELECT 1 FROM public."Appointment" a WHERE a."slotId"="AvailabilitySlot".id AND a.status='CONFIRMED' AND a."patientId"::text=current_setting('medical.patient_id',true)));
  GRANT UPDATE ("providerId") ON public."Document" TO medical_runtime;
 END IF;
END $$;
-- Locking an open slot precedes creating its appointment; this function does not modify any row.
CREATE FUNCTION public.medical_lock_booking_slot(target uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE result text;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM public."PatientProfile" p WHERE p.id::text=current_setting('medical.patient_id',true)) THEN RETURN NULL; END IF;
 SELECT s.status::text INTO result FROM public."AvailabilitySlot" s WHERE s.id=target FOR UPDATE;
 RETURN result;
END $$;
-- A patient's active membership or actual appointment with this doctor at this hospital authorizes a write.
CREATE FUNCTION public.medical_lock_doctor_patient_access(doctor_user uuid, patient_user uuid, company_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE patient_id uuid;
BEGIN
 SELECT p.id INTO patient_id FROM public."PatientProfile" p JOIN public."User" u ON u.id=p."userId"
 WHERE p."userId"=patient_user AND p.id::text=current_setting('medical.patient_id',true) AND u."disabledAt" IS NULL FOR SHARE OF p,u;
 IF NOT FOUND THEN RETURN false; END IF;
 PERFORM 1 FROM public."Membership" m JOIN public."Company" c ON c.id=m."companyId" JOIN public."User" u ON u.id=m."userId"
 WHERE m."userId"=doctor_user AND m."companyId"=company_id AND m.role='DOCTOR' AND m."endedAt" IS NULL AND c.status='ACTIVE' AND u."activatedAt" IS NOT NULL AND u."disabledAt" IS NULL FOR SHARE OF m,c,u;
 IF NOT FOUND THEN RETURN false; END IF;
 PERFORM 1 FROM public."Membership" m WHERE m."userId"=patient_user AND m."companyId"=company_id AND m.role='MEMBER' AND m."endedAt" IS NULL FOR SHARE OF m;
 IF FOUND THEN RETURN true; END IF;
 PERFORM 1 FROM public."Appointment" a JOIN public."Provider" p ON p.id=a."providerId" JOIN public."DoctorProfile" d ON d.id=a."doctorProfileId"
 WHERE a."patientId"=patient_id AND a."dependentId" IS NULL AND a.status IN ('CONFIRMED','COMPLETED') AND p."companyId"=company_id AND p.active AND d."userId"=doctor_user AND d.active
 FOR SHARE OF a,p,d;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.medical_lock_booking_slot(uuid),public.medical_lock_doctor_patient_access(uuid,uuid,uuid) FROM PUBLIC;
DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='medical_runtime') THEN
 GRANT EXECUTE ON FUNCTION public.medical_lock_booking_slot(uuid),public.medical_lock_doctor_patient_access(uuid,uuid,uuid) TO medical_runtime;
END IF; END $$;
COMMIT;
