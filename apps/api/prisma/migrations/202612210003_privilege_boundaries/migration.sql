-- Narrow runtime role changes to authenticated operator actions in the service.
CREATE FUNCTION public.medical_set_platform_role(actor uuid, target uuid, new_role public."PlatformRole")
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public AS $$
DECLARE changed integer;
BEGIN
  PERFORM 1 FROM public."User" WHERE id = actor AND "platformRole" = 'OPERATOR'
    AND "disabledAt" IS NULL FOR SHARE;
  IF actor = target OR NOT FOUND THEN RAISE EXCEPTION 'Forbidden platform role change' USING ERRCODE = '42501'; END IF;
  UPDATE public."User" SET "platformRole" = new_role WHERE id = target AND "platformRole" <> new_role;
  GET DIAGNOSTICS changed = ROW_COUNT;
  RETURN changed = 1;
END $$;
REVOKE ALL ON FUNCTION public.medical_set_platform_role(uuid,uuid,public."PlatformRole") FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.medical_set_platform_role(uuid,uuid,public."PlatformRole") TO medical_runtime;
REVOKE UPDATE ("platformRole") ON public."User" FROM medical_runtime;
-- Prisma may explicitly include its default USER role on insert; disallow privileged raw inserts.
CREATE FUNCTION public.medical_check_runtime_user_insert()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF current_user = 'medical_runtime' AND NEW."platformRole" <> 'USER' THEN
    RAISE EXCEPTION 'Privileged role requires operator action' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER medical_runtime_user_insert BEFORE INSERT ON public."User"
FOR EACH ROW EXECUTE FUNCTION public.medical_check_runtime_user_insert();

-- Move only the requested classification into restricted job metadata.
ALTER TABLE public."Document" ADD COLUMN "forcedDocumentType" text;
ALTER TABLE public."Document" ADD CONSTRAINT medical_forced_document_type CHECK (
  "forcedDocumentType" IN ('PRESCRIPTION','LAB_REPORT','DISCHARGE_SUMMARY','IMAGING_REPORT','OTHER'));
UPDATE public."Document" SET "forcedDocumentType" = draft->>'requestedType'
WHERE status IN ('QUEUED','PROCESSING') AND draft->>'requestedType' IN
 ('PRESCRIPTION','LAB_REPORT','DISCHARGE_SUMMARY','IMAGING_REPORT','OTHER');
GRANT SELECT ("forcedDocumentType"), UPDATE ("forcedDocumentType") ON public."Document" TO medical_runtime;
GRANT SELECT ("forcedDocumentType"), UPDATE ("forcedDocumentType") ON public."Document" TO medical_worker;
REVOKE SELECT (draft) ON public."Document" FROM medical_worker;
