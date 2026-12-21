import test from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException } from '@nestjs/common';
import { V2FeaturesController } from '../../../dist/v2-features.controller.js';

test('MT-14: submitting a CALL_CENTER review is rejected when the company has zero active call-center staff', async () => {
  const db = {
    membership: {
      findFirst: async () => ({ companyId: 'comp-1' }),
      findMany: async () => [],
    },
  };
  const accounts = { current: async () => ({ id: 'u-1', email: 'p@test.com', displayName: 'Patient', activatedAt: new Date() }) };
  const ctrl = new V2FeaturesController(db, accounts, {});

  await assert.rejects(
    () => ctrl.createReviewRequest({ sub: 's1' }, { target: 'CALL_CENTER', title: 'Rx #1' }),
    (err) => err instanceof BadRequestException,
  );
});
