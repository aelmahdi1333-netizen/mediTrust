import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AccountController } from '../../../dist/account.controller.js';
import { Companies } from '../../../dist/companies.js';
import { Accounts } from '../../../dist/auth.js';
import { V2FeaturesController } from '../../../dist/v2-features.controller.js';
import { Prisma } from '../../../dist/generated/prisma/client.js';

const opIdentity = {
  subject: 'op-sub',
  email: 'admin@email.com',
  emailVerified: true,
  name: 'Admin',
  mfa: true,
  authTime: Math.floor(Date.now() / 1000),
  issuedAt: Math.floor(Date.now() / 1000),
};

test('D1: createCompany creates company + admin membership in one transaction and maps P2002 to Arabic 409', async () => {
  const created = { company: null, membership: null, audits: [] };
  const tx = {
    company: {
      create: async ({ data }) => {
        created.company = data;
        return { id: 'c-new', ...data, createdAt: new Date() };
      },
    },
    user: {
      findUnique: async () => ({ id: 'u-admin', email: 'newadmin@example.com' }),
    },
    patientProfile: { createMany: async () => ({ count: 1 }) },
    membership: {
      create: async ({ data }) => {
        created.membership = data;
        return { id: 'm-1', role: data.role };
      },
    },
    auditEvent: {
      create: async ({ data }) => { created.audits.push(data.action); return { id: 'a' }; },
    },
  };
  const ctrl = new AccountController(
    { $transaction: async (fn) => fn(tx) },
    { current: async () => ({ id: 'op-1', platformRole: 'OPERATOR' }) },
    {},
  );
  const res = await ctrl.createCompany(opIdentity, { name: 'TEST-Company-2', type: 'COMPANY', adminEmail: 'newadmin@example.com', delivery: 'direct' });
  assert.equal(res.company.status, 'ACTIVE');
  assert.ok(created.company.joinCodeExpiresAt instanceof Date);
  assert.equal(created.membership.role, 'ADMIN');
  assert.ok(created.audits.includes('company.created'));

  const dupCtrl = new AccountController(
    {
      $transaction: async () => {
        throw new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: '7.10.1' });
      },
    },
    { current: async () => ({ id: 'op-1', platformRole: 'OPERATOR' }) },
    {},
  );
  await assert.rejects(
    () => dupCtrl.createCompany(opIdentity, { name: 'Dup', type: 'COMPANY', adminEmail: 'a@b.com', delivery: 'direct' }),
    /يوجد سجل مطابق بالفعل/,
  );
});

test('D2: Companies.register creates pending request and maps P2002 to Arabic 409', async () => {
  const svc = new Companies(
    {
      $transaction: async () => {
        throw new Prisma.PrismaClientKnownRequestError('Unique', { code: 'P2002', clientVersion: '7.10.1' });
      },
    },
    {},
  );
  await assert.rejects(() => svc.register({ id: 'u1' }, 'TestCo'), /يوجد طلب تسجيل شركة مطابق بالفعل/);
});

test('D3: Accounts.current allows admin-created unverified password user and rejects unknown unverified user in Arabic', async () => {
  const knownDb = {
    user: {
      findUnique: async ({ where }) =>
        where.email === 'test.ind01@example.com'
          ? { id: 'u-1', subject: 'pending:1', email: 'test.ind01@example.com', displayName: 'Test', disabledAt: null }
          : null,
    },
    $transaction: async (fn) =>
      fn({
        user: {
          updateMany: async () => ({ count: 1 }),
          findUniqueOrThrow: async () => ({ id: 'u-1', subject: 'kc-sub-1', email: 'test.ind01@example.com', disabledAt: null }),
        },
        patientProfile: { createMany: async () => ({ count: 1 }) },
      }),
  };
  const accounts = new Accounts(knownDb);
  const claimed = await accounts.current({
    subject: 'kc-sub-1',
    email: 'test.ind01@example.com',
    emailVerified: false,
    name: 'Test',
    mfa: false,
    authTime: undefined,
    issuedAt: Math.floor(Date.now() / 1000),
  });
  assert.equal(claimed.id, 'u-1');

  const unknownAccounts = new Accounts({ user: { findUnique: async () => null } });
  await assert.rejects(
    () =>
      unknownAccounts.current({
        subject: 'kc-sub-unknown',
        email: 'stranger@example.com',
        emailVerified: false,
        name: null,
        mfa: false,
        authTime: undefined,
        issuedAt: Math.floor(Date.now() / 1000),
      }),
    /يرجى تأكيد بريدك الإلكتروني/,
  );
});

test('D4: callCenterWorkspace rejects operator without company membership in Arabic', async () => {
  const ctrl = new V2FeaturesController(
    { membership: { findMany: async () => [] } },
    { current: async () => ({ id: 'op-1', platformRole: 'OPERATOR' }) },
  );
  await assert.rejects(() => ctrl.callCenterWorkspace(opIdentity), /يتطلب دخول بوابة الكول سنتر عضوية نشطة/);
});

test('D5: CardSummary in apps/web/src/main.jsx reads data.sectionStates (never undefined summary)', () => {
  const src = readFileSync(new URL('../../web/src/main.jsx', import.meta.url), 'utf8');
  assert.equal(src.includes('summary.sectionStates'), false, 'must not reference undefined summary variable');
  assert.equal(src.includes('data.sectionStates'), true, 'must read data.sectionStates');
});

test('D7: activateGuest allows standalone individual activation with no companyId', async () => {
  const audits = [];
  const emails = [];
  const tx = {
    user: {
      findUnique: async () => ({ id: 'u-guest', email: 'guest@example.com', disabledAt: new Date() }),
      update: async () => ({ id: 'u-guest', disabledAt: null }),
      findUniqueOrThrow: async () => ({
        id: 'u-guest', subject: 'kc-guest-1', email: 'guest@example.com', displayName: 'Guest', platformRole: 'USER',
        disabledAt: null, createdAt: new Date(), dailyDocumentLimit: null, dailyQuestionLimit: null, memberships: [],
      }),
    },
    patientProfile: { createMany: async () => ({ count: 1 }) },
    auditEvent: { create: async ({ data }) => { audits.push(data.action); return { id: 'a' }; } },
    notification: {
      updateMany: async () => ({ count: 1 }),
      create: async () => ({ id: 'n' }),
    },
  };
  const ctrl = new AccountController(
    { $transaction: async (fn) => fn(tx) },
    { current: async () => ({ id: 'op-1', platformRole: 'OPERATOR' }) },
    { sendTransactionalEmail: async (to) => { emails.push(to); return true; } },
  );
  const res = await ctrl.activateGuest(opIdentity, 'u-guest', {});
  assert.equal(res.id, 'u-guest');
  assert.ok(audits.includes('platform.account.activated'));
  assert.deepEqual(emails, ['guest@example.com']);
});
