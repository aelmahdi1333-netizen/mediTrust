-- MT-02: Add NEEDS_TYPE_CONFIRMATION document status for AI type mismatch confirmation.
-- Reversible note: to revert, migrate any rows with status = 'NEEDS_TYPE_CONFIRMATION' back to 'REVIEW',
-- then recreate the DocumentStatus enum without 'NEEDS_TYPE_CONFIRMATION'.
ALTER TYPE "DocumentStatus" ADD VALUE IF NOT EXISTS 'NEEDS_TYPE_CONFIRMATION';
