BEGIN;
DROP POLICY clinic_catalog_visibility_update ON "ClinicTenant";
REVOKE UPDATE ("publicBooking") ON "ClinicTenant" FROM medical_runtime;
DROP POLICY clinic_catalog_access_update ON "ClinicTenantAccess";
REVOKE UPDATE (active) ON "ClinicTenantAccess" FROM medical_runtime;
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['ClinicTenant','ClinicTenantAccess','Branch','Specialty','Doctor','DoctorClinicSchedule','ClinicSponsor'] LOOP
    EXECUTE format('REVOKE INSERT ON %I FROM medical_runtime',table_name);
    EXECUTE format('DROP POLICY clinic_catalog_insert ON %I',table_name);
    EXECUTE format('DROP POLICY clinic_catalog_read ON %I',table_name);
    EXECUTE format('ALTER TABLE %I DISABLE ROW LEVEL SECURITY',table_name);
  END LOOP;
END $$;
DROP FUNCTION public.clinic_catalog_operator();

COMMIT;

