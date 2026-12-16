import test from 'node:test';
import assert from 'node:assert/strict';
import { getPrivacyConfig } from '../../../dist/privacy-config.js';
import { AccountController } from '../../../dist/account.controller.js';

test('MT-23: getPrivacyConfig exposes exact controller, privacy contact, and retention constants', () => {
  const cfg = getPrivacyConfig();
  assert.equal(cfg.dataController, '[LEGAL ENTITY NAME], [REGISTERED ADDRESS]');
  assert.equal(cfg.privacyContact, 'privacy@[DOMAIN]');
  assert.equal(cfg.deletionSlaDays, 30);
  assert.equal(cfg.retention.medicalRecordsAndDocuments.yearsFromLastVisit, 5);
  assert.equal(cfg.retention.auditLog.months, 12);
  assert.equal(cfg.retention.authAndSessionLogs.days, 90);
  assert.equal(cfg.retention.supportTickets.months, 24);
  assert.equal(cfg.retention.accountDeletion.purgeDays, 30);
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
