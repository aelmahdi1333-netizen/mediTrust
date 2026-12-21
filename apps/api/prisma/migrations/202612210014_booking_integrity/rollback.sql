BEGIN;
DROP FUNCTION public.medical_lock_booking_relationship(uuid,uuid,uuid);
ALTER TABLE public."Appointment" DROP COLUMN "specialtyId";
COMMIT;
