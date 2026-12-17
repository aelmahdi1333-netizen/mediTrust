import test from 'node:test';
import assert from 'node:assert/strict';
import { PatientData } from '../../../dist/patient-data.js';

test('D12: PatientData.activity includes doctor.document.added reports with doctor name and company', async () => {
  const now = new Date();
  let capturedWhere = null;
  const tx = {
    patientProfile: { findUnique: async () => ({ id: 'pat-1' }) },
    $queryRaw: async () => [],
    doctorSubmission: {
      findMany: async () => [{
        id: 'sub-1',
        documentId: 'doc-99',
        entryId: null,
        doctor: { displayName: 'د. أحمد', email: 'test.doctor2@example.com' },
        company: { name: 'TEST-Company-2' },
      }],
    },
    auditEvent: {
      findMany: async ({ where }) => {
        capturedWhere = where;
        return [
          { id: 'ev-doc', action: 'doctor.document.added', resourceId: 'doc-99', createdAt: now },
        ];
      },
    },
  };
  const svc = new PatientData({ $transaction: async (fn) => fn(tx) });
  const rows = await svc.activity('u-patient');

  assert.ok(capturedWhere.OR.some((clause) => clause.resourceId?.in?.includes('doc-99')));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].action, 'doctor.document.added');
  assert.equal(rows[0].actorName, 'د. أحمد');
  assert.equal(rows[0].companyName, 'TEST-Company-2');
});
