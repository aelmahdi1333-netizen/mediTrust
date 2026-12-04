GRANT UPDATE (subject, "platformRole") ON "User" TO medical_runtime;

CREATE TYPE "ModelTarget" AS ENUM ('SERVER_OCR', 'MOBILE_GGUF');

CREATE TABLE "AiModel" (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  target "ModelTarget" NOT NULL,
  provider "OcrProvider",
  "modelId" text NOT NULL,
  "endpointUrl" text,
  "fileSizeBytes" bigint,
  sha256 text,
  enabled boolean NOT NULL DEFAULT true,
  "isDefault" boolean NOT NULL DEFAULT false,
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT ai_model_name_length CHECK (char_length(name) BETWEEN 1 AND 120),
  CONSTRAINT ai_model_id_length CHECK (char_length("modelId") BETWEEN 1 AND 200),
  CONSTRAINT ai_model_target_provider_check CHECK (
    (target = 'SERVER_OCR' AND provider IN ('local', 'openai', 'claude')) OR
    (target = 'MOBILE_GGUF' AND provider IS NULL)
  )
);

CREATE INDEX "AiModel_target_enabled_idx" ON "AiModel" (target, enabled);

GRANT SELECT, INSERT, UPDATE, DELETE ON "AiModel" TO medical_runtime;
GRANT SELECT ON "AiModel" TO medical_worker;

