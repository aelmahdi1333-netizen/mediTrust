import test from 'node:test';
import assert from 'node:assert/strict';
import { ConflictException } from '@nestjs/common';
import { Companies } from '../../../dist/companies.js';

test('Company activation: transitions PENDING -> ACTIVE, issues one-time invitation, and rejects duplicate active admin with 409', async () => {
  const operator = { id: 'op-1', platformRole: 'OPERATOR', activatedAt: new Date() };
  const identity = { subject: 'op-sub', mfa: true, authTime: Math.floor(Date.now() / 1000) };

  let company = {
    id: 'co-test-1',
    name: 'TEST-Company-Activation',
    status: 'PENDING',
    joinCode: null,
    joinCodeExpiresAt: null,
    activatedAt: null,
    requester: { id: 'req-1', email: 'req@example.test', disabledAt: null },
  };
  let adminMemberships = [];
  const invitations = [];
  const audits = [];

  const tx = {
    $queryRaw: async () => [{ id: company.id }],
    company: {
      findUniqueOrThrow: async () => company,
      findUnique: async () => company,
      update: async ({ data }) => {
        company = { ...company, ...data };
        return company;
      },
    },
    membership: {
      findFirst: async ({ where }) => adminMemberships.find((m) => m.companyId === where.companyId && m.role === where.role && !m.endedAt) ?? null,
    },
    invitation: {
      updateMany: async () => ({ count: 0 }),
      create: async ({ data }) => {
        const row = { id: `inv-${invitations.length + 1}`, ...data };
        invitations.push(row);
        return row;
      },
    },
    auditEvent: {
      create: async ({ data }) => { audits.push(data); return data; },
    },
  };
  const db = {
    $transaction: async (fn) => fn(tx),
    company: {
      findMany: async () => [company],
    },
  };
  const service = new Companies(db, { configuration: () => ({}), send: async () => true });

  const issued = await service.activate(operator, identity, company.id, true);
  assert.equal(company.status, 'ACTIVE');
  assert.ok(company.joinCode, 'must generate joinCode on activation');
  assert.ok(issued.token, 'must return one-time invitation token');
  assert.equal(invitations.length, 1);
  assert.ok(audits.some((a) => a.action === 'company.activated'));

  // Simulate the invited admin accepting and becoming an active ADMIN
  adminMemberships.push({ id: 'm-admin-1', companyId: company.id, role: 'ADMIN', endedAt: null });

  await assert.rejects(
    () => service.activate(operator, identity, company.id, true),
    (err) => err instanceof ConflictException && /active administrator/i.test(err.message),
  );
});
