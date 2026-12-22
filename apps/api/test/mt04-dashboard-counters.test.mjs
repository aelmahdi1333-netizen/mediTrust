import test from 'node:test';
import assert from 'node:assert/strict';
import { V2FeaturesController } from '../../../dist/v2-features.controller.js';

test('MT-04: analytics counters derive awaiting-review and approved counts from documentsByStatus', async () => {
  const docsByStatus = [
    { status: 'REVIEW', _count: 5 },
    { status: 'NEEDS_TYPE_CONFIRMATION', _count: 1 },
    { status: 'APPROVED', _count: 2 },
  ];
  const tx = {
    $queryRaw: async (parts) => {
      const sql = parts.join('?');
      if (sql.includes('set_config')) return [];
      assert.match(sql,/NOT (?:p|u)\.is_demo/);
      if (sql.includes('FROM "SupportRequest"')) return [{count:1}];
      if (sql.includes('AS "totalDocuments"')) return [{totalDocuments:8,failedDocuments:0}];
      if (sql.includes('AS "aiQuestionsTotal"')) return [{aiQuestionsTotal:0,aiQuestionsToday:0}];
      if (sql.includes('GROUP BY d.status')) return docsByStatus;
      if (sql.includes('GROUP BY q.model') || sql.includes('LIMIT 2000')) return [];
      assert.fail('Unexpected analytics SQL: '+sql);
    },
  };
  const db = {
    $queryRaw: async (parts) => {
      const sql=parts.join('?');
      assert.match(sql,/NOT (?:p\.|u\.)?is_demo/);
      if(sql.includes('AS "activeCompanies"'))return [{users:4,activeCompanies:2,hospitals:2,doctors:0,callCenterAgents:0}];
      if(sql.includes('AS "reviewsPendingRequests"'))return [{reviewsPendingRequests:0,reviewsCompletedToday:1}];
      assert.fail('Unexpected analytics SQL: '+sql);
    },
    $transaction: async (fn) => fn(tx),
  };
  const accounts = { current: async () => ({ id: 'op-1', platformRole: 'OPERATOR' }) };
  const controller = new V2FeaturesController(db, accounts);
  const res = await controller.analytics({ sub: 'op', mfa: true, mfaAt: Math.floor(Date.now() / 1000) });

  assert.equal(res.totals.documentsAwaitingReview, 6);
  assert.equal(res.totals.reviewsPending, 6);
  assert.equal(res.totals.reviewsVerified, 2);
  assert.equal(res.totals.reviewsCompletedToday, 1);
  assert.equal(
    res.totals.documentsAwaitingReview,
    (res.documentsByStatus.REVIEW ?? 0) + (res.documentsByStatus.NEEDS_TYPE_CONFIRMATION ?? 0),
  );
});
