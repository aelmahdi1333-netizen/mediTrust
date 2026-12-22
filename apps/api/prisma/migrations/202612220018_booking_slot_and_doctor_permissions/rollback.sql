BEGIN;
DROP FUNCTION public.medical_lock_doctor_patient_access(uuid,uuid,uuid);
DROP FUNCTION public.medical_lock_booking_slot(uuid);
DROP POLICY IF EXISTS availability_owned_booking_update ON public."AvailabilitySlot";
DROP POLICY IF EXISTS availability_directory_read ON public."AvailabilitySlot";
ALTER TABLE public."AvailabilitySlot" DISABLE ROW LEVEL SECURITY;
DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='medical_runtime') THEN
 REVOKE UPDATE ("providerId") ON public."Document" FROM medical_runtime;
END IF; END $$;
COMMIT;
