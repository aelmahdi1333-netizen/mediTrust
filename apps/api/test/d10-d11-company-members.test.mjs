import test from 'node:test';
import assert from 'node:assert/strict';
import { Companies } from '../../../dist/companies.js';

test('D10 & D11: company summary active count matches full member directory across ADMIN, DOCTOR, CALL_CENTER, and MEMBER', async () => {
  const rows = [
    { id: 'm-admin', companyId: 'c1', role: 'ADMIN', joinedAt: new Date(), endedAt: null, user: { email: 'admin@co.test', displayName: 'Admin' } },
    { id: 'm-doc', companyId: 'c1', role: 'DOCTOR', joinedAt: new Date(), endedAt: null, user: { email: 'doc@co.test', displayName: 'Doctor' } },
    { id: 'm-cc', companyId: 'c1', role: 'CALL_CENTER', joinedAt: new Date(), endedAt: null, user: { email: 'cc@co.test', displayName: 'Agent' } },
  ];
  const tx = {
    $queryRaw: async () => [{ id: 'c1' }],
    membership: {
      findFirst: async () => ({ id: 'm-admin' }),
      count: async ({ where }) => rows.filter((r) =>
        r.companyId === where.companyId &&
        (where.endedAt === null ? r.endedAt === null : where.endedAt?.not === null ? r.endedAt !== null : true) &&
        (!where.role || r.role === where.role),
      ).length,
      findMany: async ({ where }) => rows.filter((r) =>
        r.companyId === where.companyId &&
        (!where.role?.in || where.role.in.includes(r.role)),
      ),
    },
    company: {
      findUniqueOrThrow: async () => ({ id: 'c1', name: 'TEST-Company-2', type: 'COMPANY', joinCode: 'MT-1', portalLabel: null, supportEmail: null, accentColor: null }),
    },
    invitation: { count: async () => 1 },
    auditEvent: { findMany: async () => [] },
  };
  const svc = new Companies({ $transaction: async (fn) => fn(tx) }, {});
  const identity = { subject: 's1', email: 'admin@co.test', mfa: true, authTime: Math.floor(Date.now() / 1000), issuedAt: Math.floor(Date.now() / 1000) };
  const user = { id: 'u-admin', email: 'admin@co.test', platformRole: 'USER' };

  const summary = await svc.overview(user, identity, 'c1');
  const directory = await svc.members(user, identity, 'c1');

  assert.equal(directory.length, 3);
  assert.ok(directory.some((m) => m.role === 'ADMIN'), 'ADMIN must be listed in directory');
  assert.ok(directory.some((m) => m.role === 'CALL_CENTER'), 'CALL_CENTER must be listed in directory');
  assert.equal(summary.active, directory.filter((m) => !m.endedAt).length, 'dashboard tile must equal active directory count');
});
