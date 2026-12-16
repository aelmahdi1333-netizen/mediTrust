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
    $queryRaw: async () => [],
    supportRequest: { count: async () => 1 },
    document: {
      count: async ({ where } = {}) => (where?.status === 'FAILED' ? 0 : 8),
      groupBy: async () => docsByStatus,
      findMany: async () => [],
    },
    aiQuestion: {
      count: async () => 0,
      groupBy: async () => [],
      findMany: async () => [],
    },
  };
  const db = {
    user: { count: async () => 4 },
    company: { count: async () => 2 },
    membership: { count: async () => 0 },
    prescriptionReviewRequest: { count: async ({ where }) => (where?.reviewedAt ? 1 : 0) },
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
