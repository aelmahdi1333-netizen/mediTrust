BEGIN;
CREATE TABLE public."StaffActivationRepair" ("userId" uuid PRIMARY KEY, "activatedAt" timestamptz(3) NOT NULL);
REVOKE ALL ON public."StaffActivationRepair" FROM PUBLIC;
WITH repaired AS (
 UPDATE public."User" u SET "activatedAt"=CURRENT_TIMESTAMP
 WHERE u."activatedAt" IS NULL AND u."disabledAt" IS NULL AND
 (u."platformRole"='OPERATOR' OR EXISTS (
 SELECT 1 FROM public."Membership" m JOIN public."Company" c ON c.id=m."companyId"
 WHERE m."userId"=u.id AND m."endedAt" IS NULL AND c.status='ACTIVE'))
 RETURNING u.id,u."activatedAt"
)
INSERT INTO public."StaffActivationRepair" SELECT * FROM repaired;
COMMIT;
