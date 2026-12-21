BEGIN;
-- PostgreSQL range exclusions protect real appointment durations, even across
-- provider tenants where the same authenticated doctor practices.
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE TYPE "AppointmentHoldStatus" AS ENUM ('ACTIVE','EXPIRED','CONSUMED','RELEASED');
CREATE TYPE "ClinicAppointmentStatus" AS ENUM ('PENDING','CONFIRMED','CHECKED_IN','COMPLETED','CANCELLED','NO_SHOW');
CREATE TYPE "ClinicVisitType" AS ENUM ('FIRST_VISIT','FOLLOW_UP');

CREATE TABLE "ClinicTenant" (id uuid PRIMARY KEY, "companyId" uuid NOT NULL UNIQUE REFERENCES "Company"(id) ON DELETE RESTRICT ON UPDATE CASCADE, "nameAr" text NOT NULL, "nameEn" text NOT NULL,
  active boolean NOT NULL DEFAULT true, "publicBooking" boolean NOT NULL DEFAULT false);
CREATE TABLE "ClinicTenantAccess" ("tenantId" uuid NOT NULL REFERENCES "ClinicTenant"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "userId" uuid NOT NULL REFERENCES "User"(id) ON DELETE CASCADE ON UPDATE CASCADE, active boolean NOT NULL DEFAULT true,
  PRIMARY KEY ("tenantId", "userId"));
CREATE INDEX "ClinicTenantAccess_userId_idx" ON "ClinicTenantAccess"("userId");
CREATE TABLE "Branch" (id uuid PRIMARY KEY, "tenantId" uuid NOT NULL REFERENCES "ClinicTenant"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "nameAr" text NOT NULL, "nameEn" text NOT NULL, "logoUrl" text, hotline text, "themeKey" text, timezone text NOT NULL,
  active boolean NOT NULL DEFAULT true, UNIQUE ("tenantId",id));
CREATE TABLE "Specialty" (id uuid PRIMARY KEY, "tenantId" uuid NOT NULL, "branchId" uuid NOT NULL,
  "nameAr" text NOT NULL, "nameEn" text NOT NULL, "iconKey" text, active boolean NOT NULL DEFAULT true,
  FOREIGN KEY ("tenantId","branchId") REFERENCES "Branch"("tenantId",id) ON DELETE RESTRICT ON UPDATE CASCADE,
  UNIQUE ("tenantId",id));
CREATE INDEX "Specialty_tenantId_branchId_idx" ON "Specialty"("tenantId","branchId");
CREATE TABLE "Doctor" (id uuid PRIMARY KEY, "tenantId" uuid NOT NULL REFERENCES "ClinicTenant"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "doctorUserId" uuid NOT NULL REFERENCES "User"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "nameAr" text NOT NULL, "nameEn" text NOT NULL, "bioAr" text, "bioEn" text, "photoUrl" text, active boolean NOT NULL DEFAULT true,
  UNIQUE ("tenantId","doctorUserId"), UNIQUE ("tenantId",id,"doctorUserId"));
CREATE TABLE "DoctorClinicSchedule" (id uuid PRIMARY KEY, "tenantId" uuid NOT NULL, "doctorId" uuid NOT NULL,
  "doctorUserId" uuid NOT NULL, "specialtyId" uuid NOT NULL, weekday integer NOT NULL CHECK (weekday BETWEEN 1 AND 7),
  "startMinute" integer NOT NULL CHECK ("startMinute" BETWEEN 0 AND 1439), "endMinute" integer NOT NULL CHECK ("endMinute" BETWEEN 1 AND 1440),
  "slotMinutes" integer NOT NULL CHECK ("slotMinutes" BETWEEN 1 AND 720), fee numeric(12,2), currency text, active boolean NOT NULL DEFAULT true,
  CHECK ("endMinute"-"startMinute">="slotMinutes"), CHECK ((fee IS NULL AND currency IS NULL) OR (fee IS NOT NULL AND fee>=0 AND currency IS NOT NULL AND currency ~ '^[A-Z]{3}$')),
  FOREIGN KEY ("tenantId","doctorId","doctorUserId") REFERENCES "Doctor"("tenantId",id,"doctorUserId") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("tenantId","specialtyId") REFERENCES "Specialty"("tenantId",id) ON DELETE RESTRICT ON UPDATE CASCADE,
  UNIQUE ("tenantId","doctorId","doctorUserId",id));
CREATE INDEX "DoctorClinicSchedule_tenantId_doctorId_weekday_idx" ON "DoctorClinicSchedule"("tenantId","doctorId",weekday);
CREATE INDEX "DoctorClinicSchedule_tenantId_specialtyId_idx" ON "DoctorClinicSchedule"("tenantId","specialtyId");
CREATE TABLE "ClinicSponsor" (id uuid PRIMARY KEY, "tenantId" uuid NOT NULL REFERENCES "ClinicTenant"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "nameAr" text NOT NULL, "nameEn" text NOT NULL, active boolean NOT NULL DEFAULT true, UNIQUE ("tenantId",id));

CREATE TABLE "AppointmentSlot" (id uuid PRIMARY KEY, "tenantId" uuid NOT NULL, "doctorId" uuid NOT NULL, "doctorUserId" uuid NOT NULL,
  "scheduleId" uuid NOT NULL, "startAt" timestamptz(3) NOT NULL, "endAt" timestamptz(3) NOT NULL, active boolean NOT NULL DEFAULT true,
  CHECK ("endAt">"startAt"), FOREIGN KEY ("tenantId","doctorId","doctorUserId","scheduleId")
    REFERENCES "DoctorClinicSchedule"("tenantId","doctorId","doctorUserId",id) ON DELETE RESTRICT ON UPDATE CASCADE,
  UNIQUE ("tenantId",id), UNIQUE ("doctorUserId","startAt"), UNIQUE ("tenantId",id,"doctorUserId","startAt","endAt"));
CREATE INDEX "AppointmentSlot_tenantId_doctorId_startAt_idx" ON "AppointmentSlot"("tenantId","doctorId","startAt");
ALTER TABLE "AppointmentSlot" ADD CONSTRAINT clinic_slot_no_overlap EXCLUDE USING gist
  ("doctorUserId" WITH =, tstzrange("startAt","endAt",'[)') WITH &&) WHERE (active);

CREATE TABLE "AppointmentHold" (id uuid PRIMARY KEY, "tenantId" uuid NOT NULL, "slotId" uuid NOT NULL,
  "ownerUserId" uuid NOT NULL REFERENCES "User"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  status "AppointmentHoldStatus" NOT NULL DEFAULT 'ACTIVE', "expiresAt" timestamptz(3) NOT NULL, "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  CHECK ("expiresAt">"createdAt"), FOREIGN KEY ("tenantId","slotId") REFERENCES "AppointmentSlot"("tenantId",id) ON DELETE RESTRICT ON UPDATE CASCADE,
  UNIQUE ("tenantId",id,"slotId","ownerUserId"));
CREATE INDEX "AppointmentHold_tenantId_slotId_status_expiresAt_idx" ON "AppointmentHold"("tenantId","slotId",status,"expiresAt");
CREATE UNIQUE INDEX clinic_hold_active_slot ON "AppointmentHold"("slotId") WHERE status='ACTIVE';

ALTER TABLE "FamilyDependent" ADD CONSTRAINT "FamilyDependent_id_patientId_key" UNIQUE (id,"patientId");
CREATE TABLE "Appointment" (id uuid PRIMARY KEY, "tenantId" uuid NOT NULL, "slotId" uuid NOT NULL, "doctorUserId" uuid NOT NULL,
  "startAt" timestamptz(3) NOT NULL, "endAt" timestamptz(3) NOT NULL, "patientId" uuid NOT NULL REFERENCES "PatientProfile"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "dependentId" uuid, FOREIGN KEY ("dependentId","patientId") REFERENCES "FamilyDependent"(id,"patientId") ON DELETE CASCADE ON UPDATE CASCADE,
  "bookedByUserId" uuid NOT NULL REFERENCES "User"(id) ON DELETE RESTRICT ON UPDATE CASCADE, "holdId" uuid NOT NULL UNIQUE,
  "visitType" "ClinicVisitType" NOT NULL, status "ClinicAppointmentStatus" NOT NULL DEFAULT 'PENDING',
  "firstName" text NOT NULL, "lastName" text NOT NULL, gender text NOT NULL CHECK (gender IN ('FEMALE','MALE','OTHER','UNDISCLOSED')),
  "dateOfBirth" date NOT NULL, "contactMobile" text NOT NULL, "contactEmail" text, "requestChannel" text NOT NULL,
  "sponsorId" uuid, fee numeric(12,2), currency text, "createdAt" timestamptz(3) NOT NULL DEFAULT now(), "cancelledAt" timestamptz(3), "remindedAt" timestamptz(3),
  FOREIGN KEY ("tenantId","slotId","doctorUserId","startAt","endAt") REFERENCES "AppointmentSlot"("tenantId",id,"doctorUserId","startAt","endAt") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("tenantId","holdId","slotId","bookedByUserId") REFERENCES "AppointmentHold"("tenantId",id,"slotId","ownerUserId") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("tenantId","sponsorId") REFERENCES "ClinicSponsor"("tenantId",id) ON DELETE RESTRICT ON UPDATE CASCADE,
  UNIQUE ("tenantId","holdId","slotId","bookedByUserId"), CHECK ("endAt">"startAt"),
  CHECK ((fee IS NULL AND currency IS NULL) OR (fee IS NOT NULL AND fee>=0 AND currency IS NOT NULL AND currency ~ '^[A-Z]{3}$')));
CREATE INDEX "Appointment_tenantId_patientId_startAt_idx" ON "Appointment"("tenantId","patientId","startAt");
CREATE INDEX "Appointment_tenantId_doctorUserId_startAt_idx" ON "Appointment"("tenantId","doctorUserId","startAt");
CREATE UNIQUE INDEX clinic_appointment_active_doctor_start ON "Appointment"("doctorUserId","startAt") WHERE status IN ('PENDING','CONFIRMED','CHECKED_IN');
ALTER TABLE "Appointment" ADD CONSTRAINT clinic_appointment_no_overlap EXCLUDE USING gist
  ("doctorUserId" WITH =, tstzrange("startAt","endAt",'[)') WITH &&) WHERE (status IN ('PENDING','CONFIRMED','CHECKED_IN'));

-- Catalog is not editable by ordinary authenticated runtime requests.
GRANT SELECT ON "ClinicTenant", "ClinicTenantAccess", "Branch", "Specialty", "Doctor", "DoctorClinicSchedule", "ClinicSponsor" TO medical_runtime;
GRANT SELECT, INSERT ON "AppointmentSlot", "AppointmentHold", "Appointment" TO medical_runtime;
GRANT UPDATE (active) ON "AppointmentSlot" TO medical_runtime;
GRANT UPDATE (status) ON "AppointmentHold" TO medical_runtime;
GRANT UPDATE (status, "cancelledAt") ON "Appointment" TO medical_runtime;
ALTER TABLE "AppointmentSlot" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AppointmentHold" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Appointment" ENABLE ROW LEVEL SECURITY;
CREATE POLICY booking_slot_tenant ON "AppointmentSlot" TO medical_runtime USING ("tenantId"::text = current_setting('medical.booking_tenant',true));
CREATE POLICY booking_hold_tenant ON "AppointmentHold" TO medical_runtime USING ("tenantId"::text = current_setting('medical.booking_tenant',true));
CREATE POLICY booking_appointment_tenant ON "Appointment" TO medical_runtime USING ("tenantId"::text = current_setting('medical.booking_tenant',true));

CREATE FUNCTION public.clinic_doctor_enabled(tenant uuid, doctor uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
 SELECT EXISTS (SELECT 1 FROM public."ClinicTenant" t JOIN public."Company" c ON c.id=t."companyId" JOIN public."Membership" m ON m."companyId"=c.id JOIN public."User" u ON u.id=m."userId"
   WHERE t.id=tenant AND t.active AND c.type='HOSPITAL' AND c.status='ACTIVE' AND m."userId"=doctor AND m.role='DOCTOR' AND m."endedAt" IS NULL AND u."disabledAt" IS NULL)
$$;
REVOKE ALL ON FUNCTION public.clinic_doctor_enabled(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.clinic_doctor_enabled(uuid,uuid) TO medical_runtime;

-- Independently verify that a booking belongs to its authenticated owner and
-- that its exact hold is still available at the database's clock.
CREATE FUNCTION public.clinic_validate_booking() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public."PatientProfile" p WHERE p.id=NEW."patientId" AND p."userId"=NEW."bookedByUserId") THEN
    RAISE EXCEPTION 'Invalid booking patient' USING ERRCODE='23514';
  END IF;
  IF NOT public.clinic_doctor_enabled(NEW."tenantId",NEW."doctorUserId") THEN RAISE EXCEPTION 'Doctor membership unavailable' USING ERRCODE='23514'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public."AppointmentHold" h JOIN public."AppointmentSlot" s ON s.id=h."slotId"
     WHERE h.id=NEW."holdId" AND h."ownerUserId"=NEW."bookedByUserId" AND h."slotId"=NEW."slotId"
       AND h.status='ACTIVE' AND h."expiresAt">clock_timestamp() AND s.active AND s."startAt">clock_timestamp()) THEN
    RAISE EXCEPTION 'Invalid booking hold' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.clinic_validate_booking() FROM PUBLIC;
CREATE TRIGGER clinic_validate_booking BEFORE INSERT ON "Appointment" FOR EACH ROW EXECUTE FUNCTION public.clinic_validate_booking();

CREATE FUNCTION public.clinic_owned_tenants(patient uuid, owner_id uuid, dependent uuid) RETURNS TABLE(id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
 SELECT DISTINCT a."tenantId" FROM public."Appointment" a
 JOIN public."PatientProfile" p ON p.id=a."patientId"
 WHERE p.id=patient AND p."userId"=owner_id AND a."bookedByUserId"=owner_id
   AND a."dependentId" IS NOT DISTINCT FROM dependent
$$;
REVOKE ALL ON FUNCTION public.clinic_owned_tenants(uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.clinic_owned_tenants(uuid,uuid,uuid) TO medical_runtime;

-- Preserve the existing MFA-gated account deletion workflow. Only a deletion
-- request's own patient's records and holds can be removed.
CREATE FUNCTION public.clinic_purge_bookings(request_id uuid, actor_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE owner_id uuid;
BEGIN
 IF current_setting('medical.support_operator',true) IS DISTINCT FROM 'yes'
   OR NOT EXISTS (SELECT 1 FROM public."User" WHERE id=actor_id AND "platformRole"='OPERATOR' AND "disabledAt" IS NULL) THEN
   RAISE EXCEPTION 'Forbidden' USING ERRCODE='42501';
 END IF;
 SELECT "userId" INTO owner_id FROM public."SupportRequest" WHERE id=request_id AND kind='DELETION';
 IF owner_id IS NULL THEN RAISE EXCEPTION 'Invalid deletion request' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('clinic-owner:' || owner_id::text,0));
 DELETE FROM public."Appointment" WHERE "bookedByUserId"=owner_id;
 DELETE FROM public."AppointmentHold" WHERE "ownerUserId"=owner_id;
END; $$;
REVOKE ALL ON FUNCTION public.clinic_purge_bookings(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.clinic_purge_bookings(uuid,uuid) TO medical_runtime;

-- Bounded background sweep: expired holds are already logically available
-- immediately; this persists the EXPIRED state without blocking ongoing holds.
CREATE FUNCTION public.clinic_dispatch_reminders() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE inserted_count integer;
BEGIN
 WITH expired AS (
   SELECT h.id FROM public."AppointmentHold" h WHERE h.status='ACTIVE' AND h."expiresAt"<=clock_timestamp()
   ORDER BY h."expiresAt" LIMIT 500 FOR UPDATE SKIP LOCKED
 )
 UPDATE public."AppointmentHold" h SET status='EXPIRED' FROM expired e WHERE h.id=e.id;
 WITH due AS (
   SELECT a.id FROM public."Appointment" a JOIN public."User" u ON u.id=a."bookedByUserId"
   WHERE a.status='CONFIRMED' AND a."remindedAt" IS NULL AND u."disabledAt" IS NULL
     AND a."startAt">clock_timestamp() AND a."startAt"<=clock_timestamp()+interval '24 hours'
   ORDER BY a."startAt" LIMIT 100 FOR UPDATE OF a SKIP LOCKED
 ), claimed AS (
   UPDATE public."Appointment" a SET "remindedAt"=clock_timestamp() FROM due d WHERE a.id=d.id
   RETURNING a."bookedByUserId"
 )
 INSERT INTO public."Notification" (id,"userId",audience,kind,title,body)
 SELECT gen_random_uuid(), "bookedByUserId", 'USER', 'TASK_REMINDER',
   'Appointment reminder', 'Open mediTrust to review your upcoming appointment.' FROM claimed;
 GET DIAGNOSTICS inserted_count=ROW_COUNT;
 RETURN inserted_count;
END; $$;
REVOKE ALL ON FUNCTION public.clinic_dispatch_reminders() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.clinic_dispatch_reminders() TO medical_runtime;
CREATE INDEX clinic_hold_expiry ON "AppointmentHold" ("expiresAt") WHERE status='ACTIVE';
CREATE INDEX clinic_reminder_due ON "Appointment" ("startAt") WHERE status='CONFIRMED' AND "remindedAt" IS NULL;

COMMIT;
