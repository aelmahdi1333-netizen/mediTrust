import test from 'node:test';
import assert from 'node:assert/strict';
import { PatientData } from '../../../dist/patient-data.js';

test('MT-21: PatientData.entries search matches both entry title and detail fields (e.g. dischargeMedications) scoped to patientId', async () => {
  const tx = {
    patientProfile: { findUnique: async () => ({ id: 'pat-1' }) },
    $queryRaw: async () => [],
    medicalEntry: {
      findMany: async ({ where }) => {
        assert.equal(where.patientId, 'pat-1');
        return [
          { id: 'e1', kind: 'CONDITION', title: 'Hospital Discharge', details: { dischargeMedications: 'Augmentin 1g BID' }, occurredOn: null, createdAt: new Date(), documentId: null, editedAt: null, archivedAt: null, version: 1 },
          { id: 'e2', kind: 'MEDICATION', title: 'Panadol Extra', details: { dose: '500mg' }, occurredOn: null, createdAt: new Date(), documentId: null, editedAt: null, archivedAt: null, version: 1 },
        ];
      },
    },
    auditEvent: { create: async () => ({ id: 'a1' }) },
  };
  const svc = new PatientData({ $transaction: async (fn) => fn(tx) });
  const res = await svc.entries('u1', undefined, 'augmentin');
  assert.equal(res.items.length, 1);
  assert.equal(res.items[0].id, 'e1');
});
