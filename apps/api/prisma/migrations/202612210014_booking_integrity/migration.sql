BEGIN;
-- Historical rows have no reliable booking-time specialty; do not invent one.
ALTER TABLE public."Appointment" ADD COLUMN "specialtyId" uuid REFERENCES public."Specialty"(id) ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE FUNCTION public.medical_lock_booking_relationship(doctor_id uuid, provider_id uuid, specialty_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 PERFORM 1 FROM public."DoctorProfile" d
 JOIN public."User" u ON u.id=d."userId"
 JOIN public."Provider" p ON p.id=provider_id
 JOIN public."Company" c ON c.id=p."companyId"
 JOIN public."Membership" m ON m."userId"=d."userId" AND m."companyId"=c.id
 JOIN public."Specialty" sp ON sp.id=d."specialtyId"
 JOIN public."ProviderSpecialty" ps ON ps."providerId"=p.id AND ps."specialtyId"=sp.id
 WHERE d.id=doctor_id AND sp.id=specialty_id AND d.active AND u."disabledAt" IS NULL
 AND p.active AND c.status='ACTIVE' AND m.role='DOCTOR' AND m."endedAt" IS NULL AND sp.active
 FOR SHARE OF d,u,p,c,m,sp,ps;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.medical_lock_booking_relationship(uuid,uuid,uuid) FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='medical_runtime') THEN
  GRANT INSERT ("specialtyId") ON public."Appointment" TO medical_runtime;
  GRANT EXECUTE ON FUNCTION public.medical_lock_booking_relationship(uuid,uuid,uuid) TO medical_runtime;
 END IF;
END $$;
COMMIT;
