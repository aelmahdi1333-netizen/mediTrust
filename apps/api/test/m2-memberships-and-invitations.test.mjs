import test from 'node:test';
import assert from 'node:assert/strict';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Companies } from '../../../dist/companies.js';

function makeCompaniesEnv() {
  const adminUser = { id: 'admin-1', email: 'admin@co1.test', displayName: 'Admin', platformRole: 'USER', activatedAt: new Date(), disabledAt: null };
  const adminIdentity = { subject: 'oidc:admin-1', email: adminUser.email, mfa: true, authTime: Math.floor(Date.now() / 1000) };

  const memberships = new Map([
    ['m-admin-co1', { id: 'm-admin-co1', companyId: 'co-1', userId: 'admin-1', role: 'ADMIN', joinedAt: new Date(), endedAt: null }],
    ['m-member-co1', { id: 'm-member-co1', companyId: 'co-1', userId: 'u-mem', role: 'MEMBER', joinedAt: new Date(), endedAt: null }],
    ['m-doc-co1', { id: 'm-doc-co1', companyId: 'co-1', userId: 'u-doc', role: 'DOCTOR', joinedAt: new Date(), endedAt: null }],
    ['m-cc-co1', { id: 'm-cc-co1', companyId: 'co-1', userId: 'u-cc', role: 'CALL_CENTER', joinedAt: new Date(), endedAt: null }],
    ['m-doc-co2', { id: 'm-doc-co2', companyId: 'co-2', userId: 'u-doc-2', role: 'DOCTOR', joinedAt: new Date(), endedAt: null }],
  ]);

  const invitations = new Map();
  let invSeq = 1;

  const db = {
    $executeRaw: async () => 1,
    $queryRaw: async () => [{ id: 'co-1' }],
    company: {
      findUnique: async ({ where }) => ({ id: where.id, status: 'ACTIVE', type: 'COMPANY', seatLimit: 100 }),
      findUniqueOrThrow: async ({ where }) => ({ id: where.id, status: 'ACTIVE', type: 'COMPANY', seatLimit: 100 }),
    },
    membership: {
      findFirst: async ({ where }) => {
        for (const m of memberships.values()) {
          if (where.id && m.id !== where.id) continue;
          if (where.companyId && m.companyId !== where.companyId) continue;
          if (where.userId && m.userId !== where.userId) continue;
          if (where.role && m.role !== where.role) continue;
          if (where.endedAt === null && m.endedAt !== null) continue;
          return m;
        }
        return null;
      },
      findUniqueOrThrow: async ({ where }) => memberships.get(where.id),
      update: async ({ where, data }) => {
        const m = memberships.get(where.id);
        Object.assign(m, data);
        return m;
      },
      create: async ({ data }) => {
        const m = { id: `m-created-${Date.now()}-${Math.random()}`, ...data, joinedAt: new Date(), endedAt: null };
        memberships.set(m.id, m);
        return m;
      },
      count: async ({ where }) =>
        [...memberships.values()].filter((m) => m.companyId === where.companyId && (where.endedAt === null ? m.endedAt === null : true)).length,
    },
    invitation: {
      findMany: async ({ where }) =>
        [...invitations.values()].filter(
          (i) => i.companyId === where.companyId && (!where.role?.in || where.role.in.includes(i.role)),
        ),
      findFirst: async ({ where }) => {
        for (const i of invitations.values()) {
          if (where.id && i.id !== where.id) continue;
          if (where.companyId && i.companyId !== where.companyId) continue;
          if (where.role?.in && !where.role.in.includes(i.role)) continue;
          return i;
        }
        return null;
      },
      findUnique: async ({ where }) => {
        for (const i of invitations.values()) {
          if (where.tokenHash && i.tokenHash === where.tokenHash) {
            return { ...i, company: { id: i.companyId, status: 'ACTIVE', seatLimit: 100 } };
          }
        }
        return null;
      },
      updateMany: async () => ({ count: 0 }),
      create: async ({ data }) => {
        const inv = { id: `inv-${invSeq++}`, ...data, createdAt: new Date(), consumedAt: null, revokedAt: null };
        invitations.set(inv.id, inv);
        return inv;
      },
      update: async ({ where, data }) => {
        const inv = invitations.get(where.id);
        Object.assign(inv, data);
        return inv;
      },
    },
    user: {
      update: async ({ where, data }) => ({ id: where.id, ...data }),
    },
    auditEvent: {
      create: async () => ({ id: 'audit-1' }),
    },
    $transaction: async (fn) => fn(db),
  };

  const mail = { configuration: () => {}, send: async () => {} };
  const service = new Companies(db, mail);
  return { service, adminUser, adminIdentity, memberships, invitations };
}

test('M2: company admin can end MEMBER, DOCTOR, and CALL_CENTER in own company only', async () => {
  const { service, adminUser, adminIdentity, memberships } = makeCompaniesEnv();

  const endedDoc = await service.endMembership(adminUser, adminIdentity, 'co-1', 'm-doc-co1');
  assert.ok(endedDoc.endedAt);
  assert.equal(memberships.get('m-doc-co1').endedAt !== null, true);

  const endedCc = await service.endMembership(adminUser, adminIdentity, 'co-1', 'm-cc-co1');
  assert.ok(endedCc.endedAt);
  assert.equal(memberships.get('m-cc-co1').endedAt !== null, true);

  const endedMember = await service.endMembership(adminUser, adminIdentity, 'co-1', 'm-member-co1');
  assert.ok(endedMember.endedAt);

  // Cross-company attempt must fail with 404 Arabic message
  await assert.rejects(
    () => service.endMembership(adminUser, adminIdentity, 'co-1', 'm-doc-co2'),
    (err) => err instanceof NotFoundException && err.message.includes('ضمن هذه الشركة'),
  );
  assert.equal(memberships.get('m-doc-co2').endedAt, null);

  // Ending ADMIN membership must fail with 403 Arabic message
  await assert.rejects(
    () => service.endMembership(adminUser, adminIdentity, 'co-1', 'm-admin-co1'),
    (err) => err instanceof ForbiddenException && err.message.includes('مسؤول الشركة'),
  );
});

test('M2: invite(), invitations(), revokeInvitation(), and accept() preserve CALL_CENTER and DOCTOR roles', async () => {
  const { service, adminUser, adminIdentity } = makeCompaniesEnv();

  const ccInvite = await service.invite(adminUser, adminIdentity, 'co-1', 'cc@co1.test', true, 'CALL_CENTER');
  assert.equal(ccInvite.role, 'CALL_CENTER');

  const docInvite = await service.invite(adminUser, adminIdentity, 'co-1', 'doc@co1.test', true, 'DOCTOR');
  assert.equal(docInvite.role, 'DOCTOR');

  const list = await service.invitations(adminUser, adminIdentity, 'co-1');
  assert.deepEqual(
    list.map((i) => i.role).sort(),
    ['CALL_CENTER', 'DOCTOR'],
  );

  // Accept CALL_CENTER invitation and confirm role stays CALL_CENTER
  const ccUser = { id: 'u-new-cc', email: 'cc@co1.test', activatedAt: null };
  const accepted = await service.accept(ccUser, { subject: 'oidc:cc', email: 'cc@co1.test', mfa: false }, ccInvite.token);
  assert.equal(accepted.role, 'CALL_CENTER');

  // Revoke DOCTOR invitation
  const revoked = await service.revokeInvitation(adminUser, adminIdentity, 'co-1', docInvite.id);
  assert.ok(revoked.revokedAt);
  assert.equal(revoked.role, 'DOCTOR');
});
