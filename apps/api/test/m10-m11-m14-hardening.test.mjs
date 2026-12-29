import test from 'node:test';
import assert from 'node:assert/strict';
import { ForbiddenException, BadRequestException } from '@nestjs/common';
import { V2FeaturesController } from '../../../dist/v2-features.controller.js';
import { syncGoldTierOnMembershipChange, assertAiTierEligible } from '../../../dist/membership-tier.js';
import { DirectoryOperationsController } from '../../../dist/clinic-directory.js';

test('M10: openClinicQr blocks unactivated doctor with ACCOUNT_NOT_ACTIVATED', async () => {
  let dbHit = false;
  const controller = new V2FeaturesController(
    { membership: { findFirst: async () => { dbHit = true; return null; } } },
    { current: async () => ({ id: 'doc-unactivated', platformRole: 'USER', activatedAt: null }) },
    {},
    {},
  );
  await assert.rejects(
    () => controller.openClinicQr({ subject: 'sub-doc' }, { token: 'meditrust-clinic:test-token' }),
    (err) => {
      if (!(err instanceof ForbiddenException)) return false;
      const resp = err.getResponse();
      return resp?.error === 'ACCOUNT_NOT_ACTIVATED' || resp?.code === 'ACCOUNT_NOT_ACTIVATED';
    },
  );
  assert.equal(dbHit, false, 'must reject before querying memberships or clinic passes');
});

test('M11: syncGoldTierOnMembershipChange downgrades stored GOLD when company billingPeriodEnd is expired', async () => {
  const captured = [];
  let updatedTier = null;
  const now = new Date('2026-12-29T00:00:00.000Z');
  const tx = {
    user: {
      findUnique: async () => ({ platformRole: 'USER', membershipTier: 'GOLD' }),
      update: async ({ data }) => { updatedTier = data.membershipTier; return data; },
    },
    membership: {
      findFirst: async ({ where }) => {
        captured.push(where);
        return null; // Simulate no active unexpired company subscription
      },
    },
  };
  await syncGoldTierOnMembershipChange(tx, 'u-gold-expired', now);
  assert.equal(updatedTier, 'NORMAL');
  assert.deepEqual(captured[0].company.OR, [
    { billingPeriodEnd: null },
    { billingPeriodEnd: { gt: now } },
  ]);
});

test('M11: assertAiTierEligible returns clear Arabic message for NORMAL and expired GOLD', () => {
  assert.throws(
    () => assertAiTierEligible({
      platformRole: 'USER',
      storedTier: 'NORMAL',
      effectiveTier: 'NORMAL',
      hasActiveCompanySubscription: false,
      aiEligible: false,
      goldDailyDocumentLimit: 10,
      goldDailyQuestionLimit: 10,
      goldAiModelId: null,
      diamondAiModelId: null,
    }),
    (err) => err instanceof ForbiddenException
      && err.getResponse()?.code === 'AI_TIER_REQUIRED'
      && /Gold/.test(err.getResponse()?.message ?? ''),
  );
  assert.throws(
    () => assertAiTierEligible({
      platformRole: 'USER',
      storedTier: 'GOLD',
      effectiveTier: 'NORMAL',
      hasActiveCompanySubscription: false,
      aiEligible: false,
      goldDailyDocumentLimit: 10,
      goldDailyQuestionLimit: 10,
      goldAiModelId: null,
      diamondAiModelId: null,
    }),
    (err) => err instanceof ForbiddenException
      && err.getResponse()?.code === 'AI_TIER_REQUIRED'
      && /اشتراك شركة نشط/.test(err.getResponse()?.message ?? ''),
  );
});

test('M14: createSlot rejects single slots longer than 8 hours', async () => {
  let dbCalled = false;
  const controller = new DirectoryOperationsController(
    { current: async () => ({ id: 'op-1', platformRole: 'OPERATOR', activatedAt: new Date() }) },
    { $queryRaw: async () => { dbCalled = true; return [{ id: 's-1' }]; } },
    {},
  );
  const starts = new Date(Date.now() + 2 * 60 * 60 * 1000);
  const ends = new Date(starts.getTime() + 9 * 60 * 60 * 1000);
  await assert.rejects(
    () => controller.createSlot(
      { subject: 'op-sub', mfa: true, authTime: Math.floor(Date.now() / 1000) },
      { providerId: '11111111-1111-4111-8111-111111111111', doctorUserId: '22222222-2222-4222-8222-222222222222', startsAt: starts.toISOString(), endsAt: ends.toISOString() },
    ),
    (err) => err instanceof BadRequestException && /Invalid slot time/.test(err.message),
  );
  assert.equal(dbCalled, false);
});
