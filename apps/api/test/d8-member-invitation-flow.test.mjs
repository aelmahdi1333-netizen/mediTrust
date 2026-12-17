import test from 'node:test';
import assert from 'node:assert/strict';
import { AccountController } from '../../../dist/account.controller.js';

test('D8: createAccount with a company creates an Invitation (and logs invitation.created) instead of attaching an active Membership to an unclaimed pending user', async () => {
  const audits = [];
  const membershipsCreated = [];
  const invitationsCreated = [];
  const emails = [];
  const tx = {
    user: {
      findUnique: async () => null,
      create: async ({ data }) => ({ id: 'u-doc-new', ...data }),
      findUniqueOrThrow: async () => ({
        id: 'u-doc-new',
        subject: 'pending:123',
        email: 'newdoc@example.com',
        displayName: 'Dr New',
        platformRole: 'USER',
        activatedAt: null,
        disabledAt: null,
        createdAt: new Date(),
        dailyDocumentLimit: null,
        dailyQuestionLimit: null,
        memberships: [],
      }),
    },
    patientProfile: { create: async () => ({ id: 'p-1' }) },
    company: { findUnique: async () => ({ id: 'c-1', name: 'TEST-Company-2', status: 'ACTIVE' }) },
    membership: {
      create: async ({ data }) => { membershipsCreated.push(data); return { id: 'm-bad' }; },
    },
    invitation: {
      create: async ({ data }) => {
        invitationsCreated.push(data);
        return { id: 'inv-1', email: data.email, role: data.role, expiresAt: data.expiresAt };
      },
    },
    auditEvent: {
      create: async ({ data }) => { audits.push(data.action); return { id: 'a' }; },
    },
  };
  const ctrl = new AccountController(
    { $transaction: async (fn) => fn(tx) },
    { current: async () => ({ id: 'op-1', platformRole: 'OPERATOR' }) },
    { sendTransactionalEmail: async (to) => { emails.push(to); return true; } },
  );
  const res = await ctrl.createAccount(
    { subject: 'op', email: 'admin@email.com', mfa: true, authTime: Math.floor(Date.now() / 1000), issuedAt: Math.floor(Date.now() / 1000) },
    { email: 'newdoc@example.com', displayName: 'Dr New', platformRole: 'USER', companyId: 'c-1', companyRole: 'DOCTOR' },
  );

  assert.equal(membershipsCreated.length, 0, 'must NOT pre-attach active Membership before invitation acceptance');
  assert.equal(invitationsCreated.length, 1);
  assert.equal(invitationsCreated[0].role, 'DOCTOR');
  assert.ok(audits.includes('invitation.created'));
  assert.equal(res.pending, true);
  assert.ok(res.invitation?.token);
  assert.deepEqual(emails, ['newdoc@example.com']);
});
