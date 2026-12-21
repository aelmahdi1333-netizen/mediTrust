import test from 'node:test';
import assert from 'node:assert/strict';
import { getPrivacyConfig } from '../../../dist/privacy-config.js';
import { AccountController } from '../../../dist/account.controller.js';

test('MT-23: getPrivacyConfig hides unset/bracketed placeholders and serves configured controller/contact', () => {
  const prevController = process.env.PRIVACY_DATA_CONTROLLER;
  const prevContact = process.env.PRIVACY_CONTACT_EMAIL;
  try {
    delete process.env.PRIVACY_DATA_CONTROLLER;
    delete process.env.PRIVACY_CONTACT_EMAIL;
    const unsetCfg = getPrivacyConfig();
    assert.equal(unsetCfg.dataController, null);
    assert.equal(unsetCfg.privacyContact, null);

    process.env.PRIVACY_DATA_CONTROLLER = '[LEGAL ENTITY NAME], [REGISTERED ADDRESS]';
    process.env.PRIVACY_CONTACT_EMAIL = 'privacy@[DOMAIN]';
    const placeholderCfg = getPrivacyConfig();
    assert.equal(placeholderCfg.dataController, null);
    assert.equal(placeholderCfg.privacyContact, null);

    process.env.PRIVACY_DATA_CONTROLLER = 'mediTrust Health Tech LLC, Cairo, Egypt';
    process.env.PRIVACY_CONTACT_EMAIL = 'privacy@meditrust.eg';
    const liveCfg = getPrivacyConfig();
    assert.equal(liveCfg.dataController, 'mediTrust Health Tech LLC, Cairo, Egypt');
    assert.equal(liveCfg.privacyContact, 'privacy@meditrust.eg');
    assert.equal(liveCfg.deletionSlaDays, 30);
    assert.equal(liveCfg.retention.medicalRecordsAndDocuments.yearsFromLastVisit, 5);
    assert.equal(liveCfg.retention.auditLog.months, 12);
    assert.equal(liveCfg.retention.authAndSessionLogs.days, 90);
    assert.equal(liveCfg.retention.supportTickets.months, 24);
    assert.equal(liveCfg.retention.accountDeletion.purgeDays, 30);
  } finally {
    if (prevController === undefined) delete process.env.PRIVACY_DATA_CONTROLLER;
    else process.env.PRIVACY_DATA_CONTROLLER = prevController;
    if (prevContact === undefined) delete process.env.PRIVACY_CONTACT_EMAIL;
    else process.env.PRIVACY_CONTACT_EMAIL = prevContact;
  }
});

test('MT-24: requestDeletion creates DELETION request, logs account.deletion.requested, notifies user, and sends confirmation email', async () => {
  const audits = [];
  const notifications = [];
  const emails = [];
  const tx = {
    $queryRaw: async () => [],
    supportRequest: {
      create: async ({ data }) => ({ id: 'req-del-1', ...data, status: 'OPEN', createdAt: new Date() }),
    },
    auditEvent: {
      create: async ({ data }) => { audits.push(data); return { id: 'a1' }; },
    },
    notification: {
      create: async ({ data }) => { notifications.push(data); return { id: 'n1' }; },
    },
  };
  const db = { $transaction: async (fn) => fn(tx) };
  const accounts = { current: async () => ({ id: 'u-1', email: 'patient@example.com' }) };
  const mail = {
    sendTransactionalEmail: async (to, subject, body) => {
      emails.push({ to, subject, body });
      return true;
    },
  };

  const ctrl = new AccountController(db, accounts, mail);
  const res = await ctrl.requestDeletion({ sub: 's1' }, { reason: 'No longer needed' });

  assert.equal(res.slaDays, 30);
  assert.equal(res.exportPath, '/v1/me/medical-entries/export');
  assert.equal(audits[0]?.action, 'account.deletion.requested');
  assert.equal(notifications.length, 1);
  assert.ok(notifications[0].body.includes('30'));
  assert.equal(emails.length, 1);
  assert.equal(emails[0].to, 'patient@example.com');
});

test('MT-24: resolving a DELETION support ticket does NOT send a deletion completion email', async () => {
  const emails = [];
  const tx = {
    $queryRaw: async () => [],
    supportRequest: {
      updateMany: async () => ({ count: 1 }),
      findUnique: async () => ({
        id: 'req-del-2', kind: 'DELETION', status: 'RESOLVED', message: 'delete me', createdAt: new Date(),
        userId: 'u-2', user: { email: 'patient2@example.com' },
      }),
    },
    auditEvent: { create: async () => ({ id: 'a2' }) },
    notification: { create: async () => ({ id: 'n2' }) },
  };
  const db = { $transaction: async (fn) => fn(tx) };
  const accounts = { current: async () => ({ id: 'op-1', platformRole: 'OPERATOR' }) };
  const mail = {
    sendTransactionalEmail: async (to, subject, body) => { emails.push({ to, subject, body }); return true; },
  };

  const ctrl = new AccountController(db, accounts, mail);
  await ctrl.handle({ sub: 'op', mfa: true, authTime: Math.floor(Date.now() / 1000) }, 'req-del-2', { status: 'RESOLVED' });
  assert.equal(emails.length, 0);
});

test('MT-24: executeDeletionPurge deletes patient records, keeps audit trail, and only then emails completion', async () => {
  const deleted = [];
  const audits = [];
  const emails = [];
  const tx = {
    $queryRaw: async () => [],
    patientProfile: { findUnique: async ({where}) => { assert.equal(where.userId,'u-3');return {id:'pat-3'}; } },
    availabilitySlot: { updateMany: async ({where,data}) => { assert.equal(where.appointments.some.patientId,'pat-3');assert.equal(data.status,'OPEN');deleted.push('releaseSlots');return {count:1}; } },
    appointment: { deleteMany: async ({where}) => {assert.equal(where.patientId,'pat-3');deleted.push('appointments');return {count:1};} },
    supportRequest: {
      findUnique: async () => ({
        id: 'req-del-3', kind: 'DELETION', userId: 'u-3',
        user: { id: 'u-3', email: 'patient3@example.com', patientProfile: { id: 'pat-3' } },
      }),
      update: async () => ({ id: 'req-del-3', status: 'RESOLVED' }),
    },
    emergencyProfile: { deleteMany: async () => { deleted.push('emergency'); return { count: 1 }; } },
    personalTask: { deleteMany: async () => { deleted.push('tasks'); return { count: 2 }; } },
    aiQuestion: { deleteMany: async () => { deleted.push('aiQuestions'); return { count: 1 }; } },
    userAiConfig: { deleteMany: async () => { deleted.push('aiConfig'); return { count: 1 }; } },
    familyDependent: { deleteMany: async () => { deleted.push('dependents'); return { count: 0 }; } },
    clinicAccessPass: { deleteMany: async () => { deleted.push('passes'); return { count: 0 }; } },
    medicalEntry: { deleteMany: async () => { deleted.push('entries'); return { count: 4 }; } },
    document: { deleteMany: async () => { deleted.push('documents'); return { count: 3 }; } },
    pushSubscription: { deleteMany: async () => { deleted.push('push'); return { count: 1 }; } },
    notification: { deleteMany: async () => { deleted.push('notifications'); return { count: 5 }; } },
    user: { update: async () => { deleted.push('userDisabled'); return { id: 'u-3' }; } },
    auditEvent: { create: async ({ data }) => { audits.push(data); return { id: 'a3' }; } },
  };
  const db = { $transaction: async (fn) => fn(tx) };
  const accounts = { current: async () => ({ id: 'op-1', platformRole: 'OPERATOR' }) };
  const mail = {
    sendTransactionalEmail: async (to, subject, body) => { emails.push({ to, subject, body }); return true; },
  };

  const ctrl = new AccountController(db, accounts, mail);
  const res = await ctrl.executeDeletionPurge({ sub: 'op', mfa: true, authTime: Math.floor(Date.now() / 1000) }, 'req-del-3');
  assert.equal(res.status, 'RESOLVED');
  assert.equal(res.purged.documents, 3);
  assert.equal(res.purged.entries, 4);
  assert.ok(deleted.includes('emergency') && deleted.includes('documents') && deleted.includes('entries') && deleted.includes('push') && deleted.includes('notifications'));
  assert.ok(deleted.indexOf('releaseSlots') < deleted.indexOf('appointments'));
  assert.ok(deleted.indexOf('appointments') < deleted.indexOf('dependents'));
  assert.ok(deleted.indexOf('documents') < deleted.indexOf('dependents'));
  assert.equal(audits[0]?.action, 'account.deletion.purged');
  assert.equal(emails.length, 1);
  assert.equal(emails[0].to, 'patient3@example.com');
});
