import test from 'node:test';
import assert from 'node:assert/strict';
import { V2FeaturesController } from '../../../dist/v2-features.controller.js';
import { AccountController } from '../../../dist/account.controller.js';

test('MT-05: patient notifications bell queries only current userId with audience USER and excludes OPERATOR notices', async () => {
  let capturedWhere = null;
  const allRows = [
    { id: 'n1', userId: 'u1', audience: 'USER', kind: 'REVIEW_UPDATE', title: 'Your Rx is ready', body: 'ok', readAt: null, createdAt: new Date() },
    { id: 'n2', userId: 'u1', audience: 'OPERATOR', kind: 'SYSTEM', title: 'Guest waiting', body: 'other@example.com', readAt: null, createdAt: new Date() },
    { id: 'n3', userId: 'u2', audience: 'USER', kind: 'SYSTEM', title: 'Other user', body: 'secret', readAt: null, createdAt: new Date() },
  ];

  const db = {
    notification: {
      findMany: async ({ where }) => {
        capturedWhere = where;
        return allRows.filter((r) =>
          (!where.userId || r.userId === where.userId) &&
          (!where.audience || r.audience === where.audience),
        );
      },
    },
  };
  const accounts = { current: async () => ({ id: 'u1', platformRole: 'OPERATOR' }) };
  const patients = { scoped: async (_uid, fn) => fn({ personalTask: { findMany: async () => [] } }, 'p1') };

  const controller = new V2FeaturesController(db, accounts, patients);
  const res = await controller.notifications({ sub: 's1' });

  assert.equal(capturedWhere?.userId, 'u1');
  assert.equal(capturedWhere?.audience, 'USER');
  assert.equal(res.items.length, 1);
  assert.equal(res.items[0].id, 'n1');
});

test('MT-05: operator notifications inbox is forbidden to non-operators and isolated to audience OPERATOR', async () => {
  let capturedWhere = null;
  let markReadWhere = null;
  const rows = [
    { id: 'n-user', userId: 'op1', audience: 'USER', kind: 'SYSTEM', title: 'Personal', body: 'x', readAt: null, createdAt: new Date() },
    { id: 'n-op', userId: 'op1', audience: 'OPERATOR', kind: 'SYSTEM', title: 'Guest waiting', body: 'guest', readAt: null, createdAt: new Date() },
  ];
  const db = {
    notification: {
      findMany: async ({ where }) => {
        capturedWhere = where;
        return rows.filter((r) => r.userId === where.userId && r.audience === where.audience);
      },
      updateMany: async ({ where }) => {
        markReadWhere = where;
        return { count: 1 };
      },
    },
  };

  // Non-operator must get ForbiddenException
  const userCtrl = new AccountController(db, { current: async () => ({ id: 'u-plain', platformRole: 'USER' }) }, {});
  await assert.rejects(() => userCtrl.operatorNotifications({ sub: 'u' }), /Forbidden/);

  // Operator reads only OPERATOR notifications and marks read within OPERATOR audience
  const opCtrl = new AccountController(db, { current: async () => ({ id: 'op1', platformRole: 'OPERATOR' }) }, {});
  const opIdentity = { sub: 'op', mfa: true, authTime: Math.floor(Date.now() / 1000) };
  const inbox = await opCtrl.operatorNotifications(opIdentity);
  assert.equal(capturedWhere?.audience, 'OPERATOR');
  assert.equal(inbox.items.length, 1);
  assert.equal(inbox.items[0].id, 'n-op');
  assert.equal(inbox.unreadCount, 1);

  await opCtrl.markOperatorNotificationRead(opIdentity, 'n-op');
  assert.equal(markReadWhere?.audience, 'OPERATOR');
  assert.equal(markReadWhere?.userId, 'op1');
});
