BEGIN;
ALTER TABLE public."MedicalEntry" ADD COLUMN "dependentId" uuid;
ALTER TABLE public."MedicalEntry" ADD CONSTRAINT "MedicalEntry_dependentId_patientId_fkey" FOREIGN KEY ("dependentId","patientId") REFERENCES public."FamilyDependent"(id,"patientId") ON DELETE RESTRICT ON UPDATE CASCADE;
UPDATE public."MedicalEntry" e SET "dependentId"=d."dependentId" FROM public."Document" d WHERE e."documentId"=d.id AND e."patientId"=d."patientId" AND d."dependentId" IS NOT NULL;
CREATE INDEX "MedicalEntry_patientId_dependentId_createdAt_id_idx" ON public."MedicalEntry"("patientId","dependentId","createdAt",id);
-- Revoke potentially contaminated pre-existing public snapshots; never restore a leaked token.
UPDATE public."EmergencyProfile" p SET "tokenHash"=NULL,"tokenEncrypted"=NULL
WHERE EXISTS (SELECT 1 FROM public."MedicalEntry" e WHERE e."patientId"=p."patientId" AND e."dependentId" IS NOT NULL);
COMMIT;
