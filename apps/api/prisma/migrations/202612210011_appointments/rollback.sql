-- Roll back empty appointment tables; protect existing bookings and keys from loss.
BEGIN;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM "Appointment") OR EXISTS (SELECT 1 FROM "AvailabilitySlot") OR EXISTS (SELECT 1 FROM "IdempotencyKey") THEN
  RAISE EXCEPTION 'Appointment data exists; archive or migrate before rollback';
 END IF;
END $$;
DROP FUNCTION public.medical_create_availability_slot(uuid,uuid,uuid,uuid,timestamptz,timestamptz);
DROP TABLE "IdempotencyKey","Appointment","AvailabilitySlot";
DROP TYPE "AppointmentStatus","SlotStatus";
ALTER TABLE "FamilyDependent" DROP CONSTRAINT "FamilyDependent_id_patientId_key";
ALTER TABLE "PatientProfile" DROP CONSTRAINT "PatientProfile_id_userId_key";
COMMIT;
