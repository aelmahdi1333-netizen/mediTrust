ALTER TABLE "Document" DROP CONSTRAINT "Document_ocr_external_consent_check";
ALTER TABLE "Document" ADD CONSTRAINT "Document_ocr_external_consent_check"
  CHECK (COALESCE("requestedProvider" IN ('openai', 'claude', 'gemini'), false) = ("externalConsentAt" IS NOT NULL));

ALTER TABLE "AiModel" DROP CONSTRAINT "ai_model_target_provider_check";
ALTER TABLE "AiModel" ADD CONSTRAINT "ai_model_target_provider_check"
  CHECK (
    (target = 'SERVER_OCR' AND provider IN ('local', 'openai', 'claude', 'gemini')) OR
    (target = 'MOBILE_GGUF' AND provider IS NULL)
  );
