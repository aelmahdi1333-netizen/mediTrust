BEGIN;
CREATE FUNCTION public.medical_due_reminder_tasks(cutoff timestamptz)
RETURNS TABLE(id uuid,"patientId" uuid)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT t.id,t."patientId" FROM public."PersonalTask" t
 JOIN public."PatientProfile" p ON p.id=t."patientId" JOIN public."User" u ON u.id=p."userId"
 WHERE t."completedAt" IS NULL AND t."remindedAt" IS NULL AND t."dueAt"<=LEAST(cutoff,clock_timestamp()) AND u."disabledAt" IS NULL
 ORDER BY t."dueAt",t.id LIMIT 50
$$;
REVOKE ALL ON FUNCTION public.medical_due_reminder_tasks(timestamptz) FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='medical_runtime') THEN
  GRANT EXECUTE ON FUNCTION public.medical_due_reminder_tasks(timestamptz) TO medical_runtime;
 END IF;
END $$;
COMMIT;
