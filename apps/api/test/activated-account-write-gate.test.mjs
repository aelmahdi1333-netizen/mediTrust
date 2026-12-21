import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MedicalController } from '../../../dist/medical.controller.js';
import { PortalController } from '../../../dist/app.js';

const identity = {
  subject: 'sub-guest',
  email: 'guest@example.com',
  emailVerified: true,
  name: 'Guest',
  mfa: false,
  authTime: undefined,
  issuedAt: Math.floor(Date.now() / 1000),
};

test('(a) behaviour: unactivated user gets 403 ACCOUNT_NOT_ACTIVATED before touching patients stub; activated user succeeds', async () => {
  let patientsCalled = 0;
  const makePatients = () => ({
    scoped: async (_uid, fn) => { patientsCalled += 1; return fn({ document: { count: async () => 0 } }, 'p1'); },
    upload: async () => { patientsCalled += 1; return { id: 'doc-1' }; },
    add: async () => { patientsCalled += 1; return { id: 'entry-1' }; },
    deleteDocument: async () => { patientsCalled += 1; return { deleted: true }; },
  });
  const db = {
    membership: { findMany: async () => [] },
    aiModel: { findMany: async () => [] },
  };
  const guestCtrl = new MedicalController(
    db,
    { current: async () => ({ id: 'u-guest', activatedAt: null }) },
    makePatients(),
    {},
  );

  const bytes = Buffer.from('test');
  await assert.rejects(
    () => guestCtrl.upload(identity, 'image/png', { kind: 'LAB_REPORT' }, bytes),
    (e) => e.getStatus() === 403 && e.getResponse().error === 'ACCOUNT_NOT_ACTIVATED',
  );
  await assert.rejects(
    () => guestCtrl.add(identity, { kind: 'MEDICATION', title: 'Test' }),
    (e) => e.getStatus() === 403 && e.getResponse().error === 'ACCOUNT_NOT_ACTIVATED',
  );
  await assert.rejects(
    () => guestCtrl.deleteDocument(identity, '00000000-0000-4000-8000-000000000001'),
    (e) => e.getStatus() === 403 && e.getResponse().error === 'ACCOUNT_NOT_ACTIVATED',
  );
  assert.equal(patientsCalled, 0, 'patients stub must never be called for an unactivated account');

  const activeCtrl = new MedicalController(
    db,
    { current: async () => ({ id: 'u-active', activatedAt: new Date() }) },
    makePatients(),
    {},
  );
  const added = await activeCtrl.add(identity, { kind: 'MEDICATION', title: 'Test' });
  assert.equal(added.id, 'entry-1');
  assert.equal(patientsCalled, 1);
});

function methodBody(source, name) {
  const regex = new RegExp(`async\\s+${name}\\s*\\(`);
  const match = regex.exec(source);
  assert.ok(match, `handler ${name} must exist`);
  const braceStart = source.indexOf('{', match.index);
  let depth = 0;
  for (let i = braceStart; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(braceStart, i + 1);
    }
  }
  assert.fail(`unterminated handler ${name}`);
}

test('(b) coverage: every gated write handler calls requireActivated(', () => {
  const medicalSrc = readFileSync(new URL('../src/medical.controller.ts', import.meta.url), 'utf8');
  const medicalHandlers = [
    'upload', 'deleteDocument', 'reprocessDocument', 'confirmDocumentType', 'shareDocument',
    'approve', 'reject', 'add', 'edit', 'archive', 'addTask', 'setTask',
    'acceptShared', 'deleteShared', 'publish', 'revoke',
  ];
  for (const name of medicalHandlers) {
    assert.ok(methodBody(medicalSrc, name).includes('requireActivated('), `medical.controller.ts handler ${name} missing requireActivated(`);
  }

  const v2Src = readFileSync(new URL('../src/v2-features.controller.ts', import.meta.url), 'utf8');
  const v2Handlers = [
    'createDependent', 'editDependent', 'deleteDependent', 'dependentEmergency',
    'createClinicQr', 'revokeClinicQr', 'createReviewRequest', 'createMedicationReminders',
  ];
  for (const name of v2Handlers) {
    assert.ok(methodBody(v2Src, name).includes('requireActivated('), `v2-features.controller.ts handler ${name} missing requireActivated(`);
  }
});

test('(c) join flow: joinCompany stamps activatedAt when creating a membership', async () => {
  let userUpdate = null;
  const tx = {
    company: {
      findFirst: async () => ({ id: 'c1', name: 'TEST-Company-2', status: 'ACTIVE', joinCode: 'MT-1234-5678', joinCodeExpiresAt: new Date(Date.now() + 86_400_000) }),
    },
    invitation: {
      findFirst: async () => null,
    },
    membership: {
      findFirst: async () => null,
      create: async ({ data }) => ({ id: 'm1', companyId: data.companyId, role: data.role, joinedAt: new Date() }),
    },
    user: {
      update: async (args) => { userUpdate = args; return { id: args.where.id, ...args.data }; },
    },
    auditEvent: { create: async () => ({ id: 'a1' }) },
  };
  const portal = new PortalController(
    { $transaction: async (fn) => fn(tx) },
    { current: async () => ({ id: 'u-guest', email: 'guest@example.com', activatedAt: null }) },
    {},
  );
  const res = await portal.joinCompany(identity, { companyCode: 'MT-1234-5678' });
  assert.equal(res.joined, true);
  assert.equal(userUpdate?.where?.id, 'u-guest');
  assert.ok(userUpdate?.data?.activatedAt instanceof Date, 'joinCompany must stamp activatedAt');
});
