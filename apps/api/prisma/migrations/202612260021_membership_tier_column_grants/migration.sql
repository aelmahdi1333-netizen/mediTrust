-- Grant column-level privileges for the new membership tier & AI extraction columns
-- to least-privilege runtime roles (idempotent when roles exist).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'medical_runtime') THEN
    GRANT INSERT ("membershipTier"), UPDATE ("membershipTier") ON TABLE "User" TO medical_runtime;
    GRANT UPDATE ("resolvedModelId", "aiTier", "failureReason") ON TABLE "Document" TO medical_runtime;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'medical_worker') THEN
    GRANT SELECT ("resolvedModelId", "aiTier", "failureReason"), UPDATE ("failureReason") ON TABLE "Document" TO medical_worker;
  END IF;
END
$$;
