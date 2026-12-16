-- MT-26: Add PlanTier, InvoiceStatus, company billing fields, and BillingInvoice model.
-- Reversible: DROP TABLE "BillingInvoice"; ALTER TABLE "Company" DROP COLUMN "planTier", DROP COLUMN "seatLimit", DROP COLUMN "billingPeriodStart", DROP COLUMN "billingPeriodEnd"; DROP TYPE "InvoiceStatus"; DROP TYPE "PlanTier";
CREATE TYPE "PlanTier" AS ENUM ('INDIVIDUAL', 'COMPANY', 'ENTERPRISE');
CREATE TYPE "InvoiceStatus" AS ENUM ('DRAFT', 'ISSUED', 'PAID', 'VOID');

ALTER TABLE "Company"
  ADD COLUMN "planTier" "PlanTier" NOT NULL DEFAULT 'COMPANY',
  ADD COLUMN "seatLimit" INTEGER,
  ADD COLUMN "billingPeriodStart" TIMESTAMPTZ(3),
  ADD COLUMN "billingPeriodEnd" TIMESTAMPTZ(3);

CREATE TABLE "BillingInvoice" (
  "id" UUID NOT NULL,
  "companyId" UUID NOT NULL,
  "planTier" "PlanTier" NOT NULL,
  "seats" INTEGER NOT NULL DEFAULT 1,
  "amountLabel" TEXT NOT NULL,
  "periodStart" TIMESTAMPTZ(3) NOT NULL,
  "periodEnd" TIMESTAMPTZ(3) NOT NULL,
  "status" "InvoiceStatus" NOT NULL DEFAULT 'ISSUED',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "paidAt" TIMESTAMPTZ(3),
  CONSTRAINT "BillingInvoice_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BillingInvoice_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE NO ACTION ON UPDATE CASCADE
);

CREATE INDEX "BillingInvoice_companyId_createdAt_idx" ON "BillingInvoice"("companyId", "createdAt");
