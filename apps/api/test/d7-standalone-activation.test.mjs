import test from 'node:test';
import assert from 'node:assert/strict';
import { AccountController } from '../../../dist/account.controller.js';

test('D7: activateGuest persists User.activatedAt in the transaction and returns isGuest: false', async () => {
  let updatedData = null;
  let storedActivatedAt = null;
  const tx = {
    user: {
      findUnique: async () => ({ id: 'u-g2', email: 'test.ind02@example.com', disabledAt: null }),
      update: async ({ data }) => {
        updatedData = data;
        storedActivatedAt = data.activatedAt;
        return { id: 'u-g2', ...data };
      },
      findUniqueOrThrow: async () => ({
        id: 'u-g2',
        subject: 'kc-sub-g2',
        email: 'test.ind02@example.com',
        displayName: 'Guest 2',
        platformRole: 'USER',
        activatedAt: storedActivatedAt,
        disabledAt: null,
        createdAt: new Date(),
        dailyDocumentLimit: null,
        dailyQuestionLimit: null,
        memberships: [],
      }),
    },
    patientProfile: { createMany: async () => ({ count: 1 }) },
    auditEvent: { create: async () => ({ id: 'a1' }) },
    notification: {
      updateMany: async () => ({ count: 1 }),
      create: async () => ({ id: 'n1' }),
    },
  };
  const ctrl = new AccountController(
    { $transaction: async (fn) => fn(tx) },
    { current: async () => ({ id: 'op-1', platformRole: 'OPERATOR' }) },
    { sendTransactionalEmail: async () => true },
  );
  const res = await ctrl.activateGuest(
    { subject: 'op', email: 'admin@email.com', mfa: true, authTime: Math.floor(Date.now() / 1000), issuedAt: Math.floor(Date.now() / 1000) },
    'u-g2',
    {},
  );
  assert.ok(updatedData?.activatedAt instanceof Date, 'must persist activatedAt on User');
  assert.equal(res.isGuest, false, 'standalone activated user must no longer be a guest');
  assert.ok(res.activatedAt instanceof Date);
});
