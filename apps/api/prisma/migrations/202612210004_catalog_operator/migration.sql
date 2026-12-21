BEGIN;
CREATE FUNCTION public.clinic_catalog_operator() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
  SELECT EXISTS (SELECT 1 FROM public."User" WHERE id::text=current_setting('medical.clinic_operator',true)
    AND "platformRole"='OPERATOR' AND "disabledAt" IS NULL)
$$;
REVOKE ALL ON FUNCTION public.clinic_catalog_operator() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.clinic_catalog_operator() TO medical_runtime;

DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['ClinicTenant','ClinicTenantAccess','Branch','Specialty','Doctor','DoctorClinicSchedule','ClinicSponsor'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',table_name);
    EXECUTE format('CREATE POLICY clinic_catalog_read ON %I FOR SELECT TO medical_runtime USING (true)',table_name);
    EXECUTE format('CREATE POLICY clinic_catalog_insert ON %I FOR INSERT TO medical_runtime WITH CHECK (public.clinic_catalog_operator())',table_name);
    EXECUTE format('GRANT INSERT ON %I TO medical_runtime',table_name);
  END LOOP;
END $$;
GRANT UPDATE (active) ON "ClinicTenantAccess" TO medical_runtime;
CREATE POLICY clinic_catalog_access_update ON "ClinicTenantAccess" FOR UPDATE TO medical_runtime
 USING (public.clinic_catalog_operator()) WITH CHECK (public.clinic_catalog_operator());
GRANT UPDATE ("publicBooking") ON "ClinicTenant" TO medical_runtime;
CREATE POLICY clinic_catalog_visibility_update ON "ClinicTenant" FOR UPDATE TO medical_runtime
 USING (public.clinic_catalog_operator()) WITH CHECK (public.clinic_catalog_operator());
COMMIT;

