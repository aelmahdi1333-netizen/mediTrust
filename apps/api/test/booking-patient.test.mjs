import test from 'node:test';
import assert from 'node:assert/strict';
import { resolvePatient, selectedPatient } from '../../../dist/booking-patient.js';

const primary = 'aaaaaaaa-0000-4000-8000-000000000001';
const dependent = 'aaaaaaaa-0000-4000-8000-000000000002';
const outsider = 'aaaaaaaa-0000-4000-8000-000000000003';
const user = 'aaaaaaaa-0000-4000-8000-000000000004';

function fixture(enabled = true) {
  return {
    user: { findFirst: async ({ where }) => enabled && where.id === user ? { id: user } : null },
    patientProfile: { findUnique: async ({ where }) => where.userId === user ? { id: primary } : null },
    $queryRaw: async () => [],
    familyDependent: { findFirst: async ({ where }) => where.patientId === primary && where.id === dependent ? { id: dependent } : null },
  };
}

test('authenticated owner resolves self separately from owned dependent', async () => {
  const tx = fixture();
  assert.deepEqual(await resolvePatient(tx, user), { id: primary, dependentId: null });
  assert.deepEqual(await resolvePatient(tx, user, primary), { id: primary, dependentId: null });
  assert.deepEqual(await resolvePatient(tx, user, dependent), { id: primary, dependentId: dependent });
});

test('another family member ID, invalid selector and disabled account are rejected', async () => {
  await assert.rejects(resolvePatient(fixture(), user, outsider), e => e.getStatus() === 404);
  assert.throws(() => selectedPatient(['a','b']), e => e.getStatus() === 400);
  await assert.rejects(resolvePatient(fixture(false), user, dependent), e => e.getStatus() === 403);
});
