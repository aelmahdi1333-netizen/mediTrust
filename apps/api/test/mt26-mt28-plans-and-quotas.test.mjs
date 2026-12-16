import test from 'node:test';
import assert from 'node:assert/strict';
import { HttpException } from '@nestjs/common';
import { enforceCompanySeatLimit, enforceMonthlyQuota, getPlanCatalog, resolveEffectivePlan } from '../../../dist/plans.js';

test('MT-26: getPlanCatalog exposes Individual, Company, and Enterprise from config', () => {
  const catalog = getPlanCatalog();
  assert.equal(catalog.INDIVIDUAL.seatsIncluded, 1);
  assert.equal(catalog.INDIVIDUAL.documentsPerMonth, 5);
  assert.equal(catalog.INDIVIDUAL.aiQuestionsPerMonth, 50);
  assert.equal(catalog.INDIVIDUAL.maxFamilyProfiles, 5);
  assert.equal(catalog.COMPANY.documentsPerMonth, 20);
  assert.equal(catalog.COMPANY.aiQuestionsPerMonth, 200);
  assert.equal(catalog.ENTERPRISE.seatsIncluded, null);
  assert.equal(catalog.ENTERPRISE.documentsPerMonth, null);
});

test('MT-28: enforceMonthlyQuota blocks with Arabic 429 when monthly document or AI quota is reached, and allows Enterprise unlimited', async () => {
  const catalog = getPlanCatalog();
  await assert.rejects(
    () => enforceMonthlyQuota('document', 5, catalog.INDIVIDUAL),
    (err) => err instanceof HttpException && err.getStatus() === 429 && /الحد الشهري/.test(JSON.stringify(err.getResponse())),
  );
  await assert.rejects(
    () => enforceMonthlyQuota('ai_question', 200, catalog.COMPANY),
    (err) => err instanceof HttpException && err.getStatus() === 429 && /الحد الشهري/.test(JSON.stringify(err.getResponse())),
  );
  await enforceMonthlyQuota('document', 999, catalog.ENTERPRISE);
  await enforceMonthlyQuota('ai_question', 999, catalog.ENTERPRISE);
});

test('MT-28: resolveEffectivePlan picks highest active company plan or defaults to INDIVIDUAL', async () => {
  const indPlan = await resolveEffectivePlan({ membership: { findMany: async () => [] } }, 'u1');
  assert.equal(indPlan.tier, 'INDIVIDUAL');

  const compPlan = await resolveEffectivePlan(
    { membership: { findMany: async () => [{ company: { planTier: 'COMPANY' } }] } },
    'u1',
  );
  assert.equal(compPlan.tier, 'COMPANY');
});

test('MT-28: enforceCompanySeatLimit blocks when active memberships reach seatLimit', async () => {
  const fullDb = { membership: { count: async () => 5 } };
  await assert.rejects(
    () => enforceCompanySeatLimit(fullDb, { id: 'c1', planTier: 'COMPANY', seatLimit: 5 }),
    /الحد الأقصى لمقاعد الشركة/,
  );

  const openDb = { membership: { count: async () => 4 } };
  await assert.doesNotReject(() => enforceCompanySeatLimit(openDb, { id: 'c1', planTier: 'COMPANY', seatLimit: 5 }));
  await assert.doesNotReject(() => enforceCompanySeatLimit(fullDb, { id: 'c2', planTier: 'ENTERPRISE', seatLimit: null }));
});
