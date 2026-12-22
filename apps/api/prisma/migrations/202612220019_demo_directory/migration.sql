BEGIN;
ALTER TABLE public."User" ADD COLUMN is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE public."Company" ADD COLUMN is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE public."Membership" ADD COLUMN is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE public."PatientProfile" ADD COLUMN is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE public."Provider" ADD COLUMN is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE public."Specialty" ADD COLUMN is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE public."ProviderSpecialty" ADD COLUMN is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE public."DoctorProfile" ADD COLUMN is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE public."AvailabilitySlot" ADD COLUMN is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE public."Appointment" ADD COLUMN is_demo boolean NOT NULL DEFAULT false;
CREATE FUNCTION public.medical_guard_demo_marker() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $demo$
BEGIN
 IF TG_OP='UPDATE' AND OLD.is_demo AND NOT NEW.is_demo THEN
  RAISE EXCEPTION 'Demo identity cannot be removed' USING ERRCODE='42501';
 END IF;
 IF NEW.is_demo AND (TG_OP='INSERT' OR NOT OLD.is_demo) AND current_user <> (SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid=TG_RELID) THEN
  RAISE EXCEPTION 'Only table owner may mark demo records' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END;
$demo$;
CREATE TRIGGER demo_marker_guard BEFORE INSERT OR UPDATE OF is_demo ON public."User" FOR EACH ROW EXECUTE FUNCTION public.medical_guard_demo_marker();
CREATE TRIGGER demo_marker_guard BEFORE INSERT OR UPDATE OF is_demo ON public."Company" FOR EACH ROW EXECUTE FUNCTION public.medical_guard_demo_marker();
CREATE TRIGGER demo_marker_guard BEFORE INSERT OR UPDATE OF is_demo ON public."Membership" FOR EACH ROW EXECUTE FUNCTION public.medical_guard_demo_marker();
CREATE TRIGGER demo_marker_guard BEFORE INSERT OR UPDATE OF is_demo ON public."PatientProfile" FOR EACH ROW EXECUTE FUNCTION public.medical_guard_demo_marker();
CREATE TRIGGER demo_marker_guard BEFORE INSERT OR UPDATE OF is_demo ON public."Provider" FOR EACH ROW EXECUTE FUNCTION public.medical_guard_demo_marker();
CREATE TRIGGER demo_marker_guard BEFORE INSERT OR UPDATE OF is_demo ON public."Specialty" FOR EACH ROW EXECUTE FUNCTION public.medical_guard_demo_marker();
CREATE TRIGGER demo_marker_guard BEFORE INSERT OR UPDATE OF is_demo ON public."ProviderSpecialty" FOR EACH ROW EXECUTE FUNCTION public.medical_guard_demo_marker();
CREATE TRIGGER demo_marker_guard BEFORE INSERT OR UPDATE OF is_demo ON public."DoctorProfile" FOR EACH ROW EXECUTE FUNCTION public.medical_guard_demo_marker();
CREATE TRIGGER demo_marker_guard BEFORE INSERT OR UPDATE OF is_demo ON public."AvailabilitySlot" FOR EACH ROW EXECUTE FUNCTION public.medical_guard_demo_marker();
CREATE TRIGGER demo_marker_guard BEFORE INSERT OR UPDATE OF is_demo ON public."Appointment" FOR EACH ROW EXECUTE FUNCTION public.medical_guard_demo_marker();
COMMIT;
