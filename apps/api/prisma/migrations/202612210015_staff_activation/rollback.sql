BEGIN;
UPDATE public."User" u SET "activatedAt"=NULL FROM public."StaffActivationRepair" r
WHERE u.id=r."userId" AND u."activatedAt"=r."activatedAt";
DROP TABLE public."StaffActivationRepair";
COMMIT;
