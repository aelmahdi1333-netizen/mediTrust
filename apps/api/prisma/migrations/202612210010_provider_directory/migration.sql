-- Add provider and doctor directory, without records. Reverse via rollback.sql after appointments/document filter are removed.
BEGIN;
CREATE TYPE "ProviderType" AS ENUM ('HOSPITAL','CLINIC','LAB','RADIOLOGY');
CREATE TABLE "Provider" (
 id uuid PRIMARY KEY, "companyId" uuid NOT NULL UNIQUE REFERENCES "Company"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 name text NOT NULL, type "ProviderType" NOT NULL, area text NOT NULL, "addressLine" text NOT NULL, city text NOT NULL,
 phone text, "emergencyPhone" text, "open24Hours" boolean NOT NULL DEFAULT false, "photoObjectKey" text, active boolean NOT NULL DEFAULT true,
 "createdAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" timestamptz(3) NOT NULL
);
CREATE INDEX "Provider_active_name_id_idx" ON "Provider"(active,name,id);
CREATE INDEX "Provider_active_area_name_id_idx" ON "Provider"(active,area,name,id);
CREATE INDEX "Provider_active_type_name_id_idx" ON "Provider"(active,type,name,id);
CREATE TABLE "Specialty" (
 id uuid PRIMARY KEY, code text NOT NULL UNIQUE, "nameAr" text NOT NULL, "nameEn" text NOT NULL,
 "sortOrder" integer NOT NULL DEFAULT 0, active boolean NOT NULL DEFAULT true
);
CREATE INDEX "Specialty_active_sortOrder_nameAr_id_idx" ON "Specialty"(active,"sortOrder","nameAr",id);
CREATE TABLE "ProviderSpecialty" (
 "providerId" uuid NOT NULL REFERENCES "Provider"(id) ON DELETE CASCADE ON UPDATE CASCADE,
 "specialtyId" uuid NOT NULL REFERENCES "Specialty"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 PRIMARY KEY ("providerId","specialtyId")
);
CREATE INDEX "ProviderSpecialty_specialtyId_providerId_idx" ON "ProviderSpecialty"("specialtyId","providerId");
CREATE TABLE "DoctorProfile" (
 id uuid PRIMARY KEY, "userId" uuid NOT NULL UNIQUE REFERENCES "User"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "specialtyId" uuid REFERENCES "Specialty"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 title text, "bioAr" text, "bioEn" text, languages text[] NOT NULL DEFAULT ARRAY[]::text[],
 "photoObjectKey" text, active boolean NOT NULL DEFAULT true,
 "createdAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" timestamptz(3) NOT NULL
);
CREATE INDEX "DoctorProfile_active_specialtyId_userId_idx" ON "DoctorProfile"(active,"specialtyId","userId");
DO $$
BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'medical_runtime') THEN
  GRANT SELECT ON "Provider","Specialty","ProviderSpecialty","DoctorProfile" TO medical_runtime;
 END IF;
END $$;
COMMIT;
