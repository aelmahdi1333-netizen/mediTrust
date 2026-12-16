-- MT-03: Add NEEDS_INFO document status so call-center/doctor review decisions update Document.status as single source of truth.
-- Reversible note: migrate rows with status = 'NEEDS_INFO' back to 'REVIEW' and recreate DocumentStatus enum without 'NEEDS_INFO'.
ALTER TYPE "DocumentStatus" ADD VALUE IF NOT EXISTS 'NEEDS_INFO';
