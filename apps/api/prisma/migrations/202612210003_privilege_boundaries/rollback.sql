GRANT SELECT (draft) ON public."Document" TO medical_worker;
UPDATE public."Document" SET draft = coalesce(draft, '{}'::jsonb) || jsonb_build_object('requestedType', "forcedDocumentType")
WHERE "forcedDocumentType" IS NOT NULL AND status IN ('QUEUED','PROCESSING');
ALTER TABLE public."Document" DROP COLUMN "forcedDocumentType";
DROP TRIGGER medical_runtime_user_insert ON public."User";
DROP FUNCTION public.medical_check_runtime_user_insert();
GRANT UPDATE ("platformRole") ON public."User" TO medical_runtime;
DROP FUNCTION public.medical_set_platform_role(uuid,uuid,public."PlatformRole");
