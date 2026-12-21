import test from 'node:test';
import assert from 'node:assert/strict';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { V2FeaturesController } from '../../../dist/v2-features.controller.js';

test('MT-13: platform operator with no call-center membership is forbidden from call-center workspace and decide', async () => {
  const db = {
    membership: { findMany: async () => [] },
  };
  const accounts = { current: async () => ({ id: 'op-1', platformRole: 'OPERATOR', activatedAt: new Date() }) };
  const ctrl = new V2FeaturesController(db, accounts);

  await assert.rejects(() => ctrl.callCenterWorkspace({ sub: 'op' }), (e) => e instanceof ForbiddenException);
  await assert.rejects(
    () => ctrl.callCenterDecide({ sub: 'op' }, 'rev-1', { status: 'VERIFIED' }),
    (e) => e instanceof ForbiddenException,
  );
});

test('MT-13: call-center agent of company A cannot touch company B review', async () => {
  let capturedWhere = null;
  const db = {
    membership: {
      findMany: async () => [{ id: 'm1', role: 'CALL_CENTER', companyId: 'company-A', company: { id: 'company-A', name: 'A', type: 'COMPANY' } }],
    },
    $transaction: async (fn) =>
      fn({
        prescriptionReviewRequest: {
          findFirst: async ({ where }) => {
            capturedWhere = where;
            return where.companyId.in.includes('company-B') ? { id: 'rev-B', companyId: 'company-B' } : null;
          },
        },
      }),
  };
  const accounts = { current: async () => ({ id: 'agent-A', platformRole: 'USER', activatedAt: new Date() }) };
  const ctrl = new V2FeaturesController(db, accounts);

  await assert.rejects(
    () => ctrl.callCenterDecide({ sub: 'a' }, 'rev-B', { status: 'VERIFIED' }),
    (e) => e instanceof NotFoundException,
  );
  assert.deepEqual(capturedWhere?.companyId, { in: ['company-A'] });
});
