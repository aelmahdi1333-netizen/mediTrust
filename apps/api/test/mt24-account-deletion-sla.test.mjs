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
