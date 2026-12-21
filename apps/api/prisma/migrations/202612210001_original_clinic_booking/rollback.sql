BEGIN;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM "Appointment") THEN RAISE EXCEPTION 'Appointments exist; export and migrate them before rollback'; END IF;
END $$;
DROP TRIGGER clinic_validate_booking ON "Appointment";
DROP FUNCTION public.clinic_validate_booking();
DROP FUNCTION public.clinic_dispatch_reminders();
DROP FUNCTION public.clinic_purge_bookings(uuid,uuid);
DROP FUNCTION public.clinic_owned_tenants(uuid,uuid,uuid);
DROP FUNCTION public.clinic_doctor_enabled(uuid,uuid);
DROP TABLE "Appointment", "AppointmentHold", "AppointmentSlot", "ClinicSponsor", "DoctorClinicSchedule", "Doctor", "Specialty", "Branch", "ClinicTenantAccess", "ClinicTenant";
ALTER TABLE "FamilyDependent" DROP CONSTRAINT "FamilyDependent_id_patientId_key";
DROP TYPE "ClinicVisitType", "ClinicAppointmentStatus", "AppointmentHoldStatus";
COMMIT;
