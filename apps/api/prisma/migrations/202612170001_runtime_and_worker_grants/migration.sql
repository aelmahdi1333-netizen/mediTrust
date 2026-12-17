-- D1, D2, D6 & MT-24/MT-30: Grant least-privilege runtime and worker roles access to columns and tables added in 202612160003-202612160006.
-- Reversible: REVOKE the privileges granted below from medical_runtime and medical_worker.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'medical_runtime') THEN
    -- D1 & D2: Company columns added in MT-06 and MT-26
    GRANT INSERT ("joinCodeExpiresAt", "joinCodeRotatedAt", "planTier", "seatLimit", "billingPeriodStart", "billingPeriodEnd"),
          UPDATE ("joinCodeExpiresAt", "joinCodeRotatedAt", "planTier", "seatLimit", "billingPeriodStart", "billingPeriodEnd")
      ON TABLE "Company" TO medical_runtime;

    -- MT-30: PersonalTask.remindedAt update + PushSubscription table
    GRANT UPDATE ("remindedAt") ON TABLE "PersonalTask" TO medical_runtime;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "PushSubscription" TO medical_runtime;

    -- MT-26: BillingInvoice table
    GRANT SELECT, INSERT, UPDATE ON TABLE "BillingInvoice" TO medical_runtime;

    -- MT-24: DELETE privileges for MFA-gated account deletion purge
    GRANT DELETE ON TABLE "EmergencyProfile", "PersonalTask", "AiQuestion", "UserAiConfig",
      "FamilyDependent", "ClinicAccessPass", "MedicalEntry", "Document", "Notification"
      TO medical_runtime;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'medical_worker') THEN
    -- D6: ExtractionWorker RETURNING d.draft needs SELECT on Document.draft
    GRANT SELECT ("draft") ON TABLE "Document" TO medical_worker;
  END IF;
END
$$;
