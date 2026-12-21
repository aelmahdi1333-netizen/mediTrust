-- Create appointment slots, patient appointments, and idempotency records. Reverse using rollback.sql.
BEGIN;
ALTER TABLE "PatientProfile" ADD CONSTRAINT "PatientProfile_id_userId_key" UNIQUE (id,"userId");
ALTER TABLE "FamilyDependent" ADD CONSTRAINT "FamilyDependent_id_patientId_key" UNIQUE (id,"patientId");
CREATE TYPE "SlotStatus" AS ENUM ('OPEN','HELD','BOOKED','CLOSED');
CREATE TYPE "AppointmentStatus" AS ENUM ('CONFIRMED','CANCELLED_BY_PATIENT','CANCELLED_BY_PROVIDER','COMPLETED','NO_SHOW');
CREATE TABLE "AvailabilitySlot" (
 id uuid PRIMARY KEY,
 "doctorProfileId" uuid NOT NULL REFERENCES "DoctorProfile"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "providerId" uuid NOT NULL REFERENCES "Provider"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "startsAt" timestamptz(3) NOT NULL, "endsAt" timestamptz(3) NOT NULL, status "SlotStatus" NOT NULL DEFAULT 'OPEN',
 "createdAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE ("doctorProfileId","startsAt"), UNIQUE (id,"doctorProfileId","providerId"),
 CHECK ("endsAt" > "startsAt" AND EXTRACT(EPOCH FROM ("endsAt"-"startsAt"))::numeric % 60 = 0)
);
CREATE INDEX "AvailabilitySlot_status_startsAt_idx" ON "AvailabilitySlot"(status,"startsAt");
CREATE INDEX "AvailabilitySlot_doctorProfileId_status_startsAt_id_idx" ON "AvailabilitySlot"("doctorProfileId",status,"startsAt",id);
CREATE INDEX "AvailabilitySlot_providerId_status_startsAt_idx" ON "AvailabilitySlot"("providerId",status,"startsAt");
CREATE TABLE "Appointment" (
 id uuid PRIMARY KEY,
 "patientId" uuid NOT NULL, "dependentId" uuid,
 "doctorProfileId" uuid NOT NULL REFERENCES "DoctorProfile"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "providerId" uuid NOT NULL REFERENCES "Provider"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "slotId" uuid, status "AppointmentStatus" NOT NULL DEFAULT 'CONFIRMED',
 "scheduledFor" timestamptz(3) NOT NULL, "durationMinutes" integer NOT NULL,
 reason text, "createdByUserId" uuid NOT NULL REFERENCES "User"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "cancelledAt" timestamptz(3), "cancelReason" text, version integer NOT NULL DEFAULT 0,
 "createdAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" timestamptz(3) NOT NULL,
 FOREIGN KEY ("patientId","createdByUserId") REFERENCES "PatientProfile"(id,"userId") ON DELETE RESTRICT ON UPDATE CASCADE,
 FOREIGN KEY ("dependentId","patientId") REFERENCES "FamilyDependent"(id,"patientId") ON DELETE RESTRICT ON UPDATE CASCADE,
 FOREIGN KEY ("slotId","doctorProfileId","providerId") REFERENCES "AvailabilitySlot"(id,"doctorProfileId","providerId") ON DELETE RESTRICT ON UPDATE CASCADE,
 UNIQUE (id,"createdByUserId"),
 CHECK ("durationMinutes" > 0 AND version >= 0 AND char_length(reason) <= 280 AND char_length("cancelReason") <= 280)
);
CREATE UNIQUE INDEX appointment_active_doctor_start ON "Appointment"("doctorProfileId","scheduledFor") WHERE status = 'CONFIRMED';
CREATE UNIQUE INDEX appointment_active_slot ON "Appointment"("slotId") WHERE status = 'CONFIRMED' AND "slotId" IS NOT NULL;
CREATE INDEX "Appointment_patientId_scheduledFor_id_idx" ON "Appointment"("patientId","scheduledFor",id);
CREATE INDEX "Appointment_patientId_status_scheduledFor_id_idx" ON "Appointment"("patientId",status,"scheduledFor",id);
CREATE INDEX "Appointment_dependentId_scheduledFor_id_idx" ON "Appointment"("dependentId","scheduledFor",id);
CREATE INDEX "Appointment_doctorProfileId_scheduledFor_id_idx" ON "Appointment"("doctorProfileId","scheduledFor",id);
CREATE INDEX "Appointment_slotId_idx" ON "Appointment"("slotId");
CREATE TABLE "IdempotencyKey" (
 id uuid PRIMARY KEY, "userId" uuid NOT NULL REFERENCES "User"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 key text NOT NULL, "requestHash" text NOT NULL, "appointmentId" uuid NOT NULL,
 "createdAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY ("appointmentId","userId") REFERENCES "Appointment"(id,"createdByUserId") ON DELETE CASCADE ON UPDATE CASCADE,
 UNIQUE ("userId",key), CHECK (char_length(key) BETWEEN 8 AND 128 AND "requestHash" ~ '^[a-f0-9]{64}$')
);
CREATE INDEX "IdempotencyKey_appointmentId_idx" ON "IdempotencyKey"("appointmentId");
ALTER TABLE "Appointment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "IdempotencyKey" ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='medical_runtime') THEN
  CREATE POLICY appointments_owner ON "Appointment" TO medical_runtime
    USING ("patientId"::text = current_setting('medical.patient_id',true));
  CREATE POLICY appointment_keys_owner ON "IdempotencyKey" TO medical_runtime
    USING (EXISTS (SELECT 1 FROM "PatientProfile" p WHERE p.id::text = current_setting('medical.patient_id',true) AND p."userId" = "IdempotencyKey"."userId"));
  GRANT SELECT ON "AvailabilitySlot","Appointment","IdempotencyKey" TO medical_runtime;
  GRANT INSERT (id,"patientId","dependentId","doctorProfileId","providerId","slotId",status,"scheduledFor","durationMinutes",reason,"createdByUserId","cancelledAt","cancelReason",version,"createdAt","updatedAt"),
    UPDATE ("doctorProfileId","providerId","slotId",status,"scheduledFor","durationMinutes","cancelledAt","cancelReason",version,"updatedAt")
    ON "Appointment" TO medical_runtime;
  GRANT UPDATE (status) ON "AvailabilitySlot" TO medical_runtime;
  GRANT DELETE ON "Appointment" TO medical_runtime;
  GRANT INSERT (id,"userId",key,"requestHash","appointmentId","createdAt") ON "IdempotencyKey" TO medical_runtime;
 END IF;
END $$;

CREATE FUNCTION public.medical_create_availability_slot(actor uuid,target uuid,doctor_user uuid,provider_id uuid,slot_start timestamptz,slot_end timestamptz)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE doctor_id uuid; company_id uuid;
BEGIN
 SELECT p."companyId" INTO company_id FROM public."Provider" p JOIN public."Company" c ON c.id=p."companyId" WHERE p.id=provider_id AND p.active AND c.status='ACTIVE';
 IF NOT FOUND THEN RAISE EXCEPTION 'PROVIDER_NOT_ACTIVE' USING ERRCODE='22023'; END IF;
 PERFORM 1 FROM public."User" u WHERE u.id=actor AND u."activatedAt" IS NOT NULL AND u."disabledAt" IS NULL AND
 (u."platformRole"='OPERATOR' OR EXISTS (SELECT 1 FROM public."Membership" m WHERE m."userId"=actor AND m."companyId"=company_id AND m.role='ADMIN' AND m."endedAt" IS NULL));
 IF NOT FOUND THEN RAISE EXCEPTION 'Provider operator required' USING ERRCODE='42501'; END IF;
 SELECT d.id INTO doctor_id FROM public."DoctorProfile" d JOIN public."User" u ON u.id=d."userId"
 WHERE d."userId"=doctor_user AND d.active AND u."disabledAt" IS NULL AND EXISTS
 (SELECT 1 FROM public."Membership" m WHERE m."userId"=doctor_user AND m."companyId"=company_id AND m.role='DOCTOR' AND m."endedAt" IS NULL)
 FOR UPDATE OF d;
 IF NOT FOUND OR slot_start<=clock_timestamp() OR slot_end<=slot_start OR EXTRACT(EPOCH FROM(slot_end-slot_start))::numeric % 60<>0 THEN
 RAISE EXCEPTION 'Invalid slot' USING ERRCODE='22023'; END IF;
 IF EXISTS (SELECT 1 FROM public."AvailabilitySlot" s WHERE s."doctorProfileId"=doctor_id AND s.status <> 'CLOSED' AND s."startsAt"<slot_end AND s."endsAt">slot_start) THEN
 RAISE EXCEPTION 'SLOT_UNAVAILABLE' USING ERRCODE='23505'; END IF;
 INSERT INTO public."AvailabilitySlot"(id,"doctorProfileId","providerId","startsAt","endsAt") VALUES(target,doctor_id,provider_id,slot_start,slot_end);
 INSERT INTO public."AuditEvent"(id,"actorId","companyId","resourceId",action) VALUES(gen_random_uuid(),actor,company_id,target,'medical.availability.created');
 RETURN target;
END $$;
REVOKE ALL ON FUNCTION public.medical_create_availability_slot(uuid,uuid,uuid,uuid,timestamptz,timestamptz) FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='medical_runtime') THEN
  GRANT EXECUTE ON FUNCTION public.medical_create_availability_slot(uuid,uuid,uuid,uuid,timestamptz,timestamptz) TO medical_runtime;
 END IF;
END $$;
COMMIT;
