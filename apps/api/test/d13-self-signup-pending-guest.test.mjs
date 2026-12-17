import test from 'node:test';
import assert from 'node:assert/strict';
import { Accounts } from '../../../dist/auth.js';

test('D13: Accounts.current creates a pending guest User (activatedAt: null) and notifies OPERATORs on fresh self sign-up', async () => {
  const notifications = [];
  const audits = [];
  const tx = {
    user: {
      create: async ({ data }) => ({ id: 'u-fresh', ...data, platformRole: 'USER', disabledAt: null }),
      findMany: async () => [{ id: 'op-1' }],
    },
    patientProfile: { createMany: async () => ({ count: 1 }) },
    auditEvent: { create: async ({ data }) => { audits.push(data.action); return { id: 'a' }; } },
    notification: { create: async ({ data }) => { notifications.push(data); return { id: 'n' }; } },
  };
  const db = {
    user: { findUnique: async () => null },
    $transaction: async (fn) => fn(tx),
  };
  const accounts = new Accounts(db);
  const user = await accounts.current({
    subject: 'kc-sub-fresh',
    email: 'test.doctor3@example.com',
    emailVerified: false,
    name: 'Fresh User',
    mfa: false,
    authTime: undefined,
    issuedAt: Math.floor(Date.now() / 1000),
  });

  assert.equal(user.email, 'test.doctor3@example.com');
  assert.equal(user.activatedAt, null, 'must be created as pending guest');
  assert.ok(audits.includes('guest.registered'));
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].audience, 'OPERATOR');
});
