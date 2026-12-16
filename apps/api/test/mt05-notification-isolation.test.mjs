import test from 'node:test';
import assert from 'node:assert/strict';
import { V2FeaturesController } from '../../../dist/v2-features.controller.js';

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
