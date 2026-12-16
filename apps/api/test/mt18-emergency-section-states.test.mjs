import test from 'node:test';
import assert from 'node:assert/strict';
import { Emergency } from '../../../dist/emergency.js';

test('MT-18: Emergency.publish distinguishes SHARED, WITHHELD, and NONE_RECORDED per clinical section', async () => {
  process.env.EMERGENCY_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  process.env.WEB_ORIGIN = 'https://meditrust.example.com';

  const tx = {
    $queryRaw: async () => [{ locked: 1 }],
    medicalEntry: {
      findMany: async () => [
        { id: 'e1', version: 1, kind: 'ALLERGY', title: 'Penicillin', details: {}, createdAt: new Date(), editedAt: null, documentId: null },
      ],
      count: async ({ where }) => {
        if (where.kind === 'ALLERGY') return 1;
        if (where.kind === 'CONDITION') return 2; // patient has 2 conditions but shared 0 -> WITHHELD
        return 0; // patient has 0 medications -> NONE_RECORDED
      },
    },
    membership: { findFirst: async () => null },
    emergencyProfile: {
      findUnique: async () => null,
      upsert: async () => ({}),
    },
    auditEvent: { create: async () => ({ id: 'a1' }) },
  };

  const patients = { scoped: async (_uid, fn) => fn(tx, 'pat-1') };
  const svc = new Emergency({}, patients);
  const res = await svc.publish('u1', ['e1'], 'Patient', false, [1]);

  assert.equal(res.summary.sectionStates.ALLERGY, 'SHARED');
  assert.equal(res.summary.sectionStates.CONDITION, 'WITHHELD');
  assert.equal(res.summary.sectionStates.MEDICATION, 'NONE_RECORDED');
});
