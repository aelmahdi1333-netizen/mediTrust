import test from 'node:test';
import assert from 'node:assert/strict';
import { ForbiddenException, HttpException } from '@nestjs/common';
import { MedicalController } from '../../../dist/medical.controller.js';
import { AccountController } from '../../../dist/account.controller.js';
import {
  resolveEffectiveAiEntitlement,
  resolveTierServerModel,
  sanitizeDocumentForClient,
} from '../../../dist/membership-tier.js';

const GOLD_MODEL_ID = '11111111-1111-4111-8111-111111111111';
const DIAMOND_MODEL_ID = '22222222-2222-4222-8222-222222222222';

function makeEnv() {
  const users = new Map([
    ['u-normal', { id: 'u-normal', email: 'normal@example.com', platformRole: 'USER', membershipTier: 'NORMAL', activatedAt: new Date(), disabledAt: null }],
    ['u-gold', { id: 'u-gold', email: 'gold@example.com', platformRole: 'USER', membershipTier: 'GOLD', activatedAt: new Date(), disabledAt: null }],
    ['u-gold-no-co', { id: 'u-gold-no-co', email: 'gold.noco@example.com', platformRole: 'USER', membershipTier: 'GOLD', activatedAt: new Date(), disabledAt: null }],
    ['u-diamond', { id: 'u-diamond', email: 'diamond@example.com', platformRole: 'USER', membershipTier: 'DIAMOND', activatedAt: new Date(), disabledAt: null }],
    ['u-op', { id: 'u-op', email: 'op@example.com', platformRole: 'OPERATOR', membershipTier: 'NORMAL', activatedAt: new Date(), disabledAt: null }],
  ]);

  const activeMemberships = new Set(['u-gold']);
  const models = [
    { id: GOLD_MODEL_ID, name: 'Gemini Flash (Gold)', target: 'SERVER_OCR', provider: 'gemini', modelId: 'gemini-2.5-flash', enabled: true, isDefault: false, apiKeyEncrypted: 'enc-key-1', endpointUrl: null },
    { id: DIAMOND_MODEL_ID, name: 'Gemini Pro (Diamond)', target: 'SERVER_OCR', provider: 'gemini', modelId: 'gemini-3.5-pro', enabled: true, isDefault: true, apiKeyEncrypted: 'enc-key-2', endpointUrl: null },
  ];
  const policy = {
    id: 1,
    defaultDailyDocumentLimit: 5,
    defaultDailyQuestionLimit: 5,
    goldDailyDocumentLimit: 10,
    goldDailyQuestionLimit: 10,
    goldAiModelId: GOLD_MODEL_ID,
    diamondAiModelId: DIAMOND_MODEL_ID,
  };

  // Track uploaded docs per user for quota simulation
  const docsByUser = new Map();
  const countValidToday = (uid) =>
    (docsByUser.get(uid) ?? []).filter((d) => d.status !== 'FAILED' && d.requestedProvider !== 'manual').length;

  const db = {
    user: {
      findUnique: async ({ where }) => users.get(where.id) ?? null,
      findUniqueOrThrow: async ({ where }) => {
        const u = users.get(where.id);
        if (!u) throw new Error('NotFound');
        return u;
      },
      update: async ({ where, data }) => {
        const u = users.get(where.id);
        Object.assign(u, data);
        return { ...u, subject: 'sub', memberships: [] };
      },
    },
    membership: {
      findFirst: async ({ where }) => (activeMemberships.has(where.userId) ? { id: 'm-1' } : null),
    },
    platformPolicy: {
      findUnique: async () => ({ ...policy }),
      upsert: async ({ update }) => {
        Object.assign(policy, update);
        return { ...policy };
      },
    },
    aiModel: {
      findMany: async () => models.filter((m) => m.enabled),
      findFirst: async ({ where }) => models.find((m) => m.id === where.id) ?? null,
    },
    auditEvent: { create: async () => ({ id: 'a-1' }) },
    notification: { create: async () => ({ id: 'n-1' }) },
    $transaction: async (fn) => fn(db),
  };

  const accounts = {
    current: async (identity) => users.get(identity.subject),
  };

  const patients = {
    documentQuota: async (userId) => {
      const ent = await resolveEffectiveAiEntitlement(db, userId);
      const usedToday = countValidToday(userId);
      if (ent.effectiveTier === 'NORMAL') {
        return { tier: 'NORMAL', aiEligible: false, unlimited: false, dailyLimit: 0, usedToday: 0, remainingToday: 0 };
      }
      if (ent.effectiveTier === 'DIAMOND') {
        return { tier: 'DIAMOND', aiEligible: true, unlimited: true, dailyLimit: null, usedToday, remainingToday: null };
      }
      return { tier: 'GOLD', aiEligible: true, unlimited: false, dailyLimit: ent.goldDailyDocumentLimit, usedToday, remainingToday: Math.max(0, ent.goldDailyDocumentLimit - usedToday) };
    },
    upload: async (userId, kind, _body, _mime, selection, _depId, tierMeta) => {
      const q = await patients.documentQuota(userId);
      if (!q.aiEligible) throw new ForbiddenException({ code: 'AI_TIER_REQUIRED' });
      if (!q.unlimited && q.dailyLimit !== null && q.usedToday >= q.dailyLimit) {
        throw new HttpException({ code: 'GOLD_DAILY_QUOTA_EXCEEDED' }, 429);
      }
      const list = docsByUser.get(userId) ?? [];
      const doc = {
        id: `doc-${list.length + 1}`,
        kind,
        status: 'QUEUED',
        provider: `${selection.provider}:secret-model`,
        requestedProvider: selection.provider,
        resolvedModelId: tierMeta?.resolvedModelId ?? null,
        aiTier: tierMeta?.aiTier ?? null,
      };
      list.push(doc);
      docsByUser.set(userId, list);
      return doc;
    },
    listDocuments: async (userId) => docsByUser.get(userId) ?? [],
    askAiAboutReports: async (userId, question, _docId, aiModelId, usePersonalKey) => ({
      item: { id: 'q-1', question, answer: 'ok', model: 'gemini:gemini-2.5-flash', usedPersonalKey: Boolean(usePersonalKey), aiModelId },
      quota: { usedToday: 1 },
    }),
  };

  return { db, accounts, patients, users, models, policy, docsByUser };
}

test('1. Normal user is blocked from AI upload & AI questions, and sees no models', async () => {
  const { db, accounts, patients } = makeEnv();
  const ctrl = new MedicalController(db, accounts, patients, {});
  const id = { subject: 'u-normal', email: 'normal@example.com', mfa: true };

  const opts = await ctrl.processingOptions(id);
  assert.equal(opts.tier, 'NORMAL');
  assert.equal(opts.aiEligible, false);
  assert.deepEqual(opts.providers, []);
  assert.deepEqual(opts.models, []);

  await assert.rejects(
    () => ctrl.upload(id, 'image/jpeg', { kind: 'PRESCRIPTION', consent: '1' }, Buffer.from('img')),
    (err) => err instanceof ForbiddenException && err.getResponse().code === 'AI_TIER_REQUIRED',
  );
  await assert.rejects(
    () => ctrl.askAi(id, { question: 'ما هو الدواء؟', aiModelId: DIAMOND_MODEL_ID, usePersonalKey: true }),
    (err) => err instanceof ForbiddenException && err.getResponse().code === 'AI_TIER_REQUIRED',
  );
});

test('2. Gold user without active company subscription falls back to NORMAL', async () => {
  const { db } = makeEnv();
  const ent = await resolveEffectiveAiEntitlement(db, 'u-gold-no-co');
  assert.equal(ent.effectiveTier, 'NORMAL');
  assert.equal(ent.aiEligible, false);
});

test('3. Gold user succeeds up to 10/day, 11th returns 429, failed doc frees slot, no model leaked', async () => {
  const { db, accounts, patients, docsByUser } = makeEnv();
  const ctrl = new MedicalController(db, accounts, patients, {});
  const id = { subject: 'u-gold', email: 'gold@example.com', mfa: true };

  const opts = await ctrl.processingOptions(id);
  assert.equal(opts.tier, 'GOLD');
  assert.equal(opts.aiEligible, true);
  assert.deepEqual(opts.providers, ['ai']);
  assert.deepEqual(opts.models, []);
  assert.equal(opts.quota.remainingToday, 10);

  for (let i = 1; i <= 10; i++) {
    const res = await ctrl.upload(id, 'PRESCRIPTION', { kind: 'PRESCRIPTION', provider: 'openai', consent: '1' }, Buffer.from(`img-${i}`));
    assert.equal(res.provider, null);
    assert.equal(res.requestedProvider, null);
    assert.equal('resolvedModelId' in res, false);
    assert.equal(res.aiTier, 'GOLD');
  }

  // Verify server assigned GOLD_MODEL_ID internally (ignoring client provider=openai)
  const stored = docsByUser.get('u-gold');
  assert.equal(stored[0].resolvedModelId, GOLD_MODEL_ID);

  // 11th must fail with 429
  await assert.rejects(
    () => ctrl.upload(id, 'PRESCRIPTION', { kind: 'PRESCRIPTION', consent: '1' }, Buffer.from('img-11')),
    (err) => err instanceof HttpException && err.getStatus() === 429,
  );

  // If 1 doc fails due to system error, slot is freed and 11th succeeds!
  stored[0].status = 'FAILED';
  const recovered = await ctrl.upload(id, 'PRESCRIPTION', { kind: 'PRESCRIPTION', consent: '1' }, Buffer.from('img-11'));
  assert.equal(recovered.status, 'QUEUED');
});

test('4. Diamond user succeeds past 10/day, uses diamond model with safe fallback, no model leaked', async () => {
  const { db, accounts, patients, models, docsByUser } = makeEnv();
  const ctrl = new MedicalController(db, accounts, patients, {});
  const id = { subject: 'u-diamond', email: 'diamond@example.com', mfa: true };

  for (let i = 1; i <= 12; i++) {
    const res = await ctrl.upload(id, 'LAB_REPORT', { kind: 'LAB_REPORT', consent: '1' }, Buffer.from(`d-${i}`));
    assert.equal(res.provider, null);
    assert.equal(res.aiTier, 'DIAMOND');
  }
  assert.equal(docsByUser.get('u-diamond')[0].resolvedModelId, DIAMOND_MODEL_ID);

  // Safe fallback if diamond model is disabled
  models[1].enabled = false;
  const ent = await resolveEffectiveAiEntitlement(db, 'u-diamond');
  const fallback = await resolveTierServerModel(db, 'DIAMOND', ent);
  assert.equal(fallback.id, GOLD_MODEL_ID);
  assert.equal(fallback.fallbackUsed, true);
});

test('5. Only Operator can change tier models and user tiers', async () => {
  const { db, accounts } = makeEnv();
  const accCtrl = new AccountController(db, accounts, {});
  const userId = { subject: 'u-gold', email: 'gold@example.com', mfa: true, authTime: Math.floor(Date.now() / 1000) };
  const opId = { subject: 'u-op', email: 'op@example.com', mfa: true, authTime: Math.floor(Date.now() / 1000) };

  await assert.rejects(
    () => accCtrl.updatePolicy(userId, { goldAiModelId: GOLD_MODEL_ID }),
    ForbiddenException,
  );
  await assert.rejects(
    () => accCtrl.setTier(userId, 'u-normal', { membershipTier: 'DIAMOND' }),
    ForbiddenException,
  );

  const updatedPolicy = await accCtrl.updatePolicy(opId, {
    goldAiModelId: GOLD_MODEL_ID,
    diamondAiModelId: DIAMOND_MODEL_ID,
    goldDailyDocumentLimit: 10,
  });
  assert.equal(updatedPolicy.goldAiModelId, GOLD_MODEL_ID);
  assert.equal(updatedPolicy.diamondAiModelId, DIAMOND_MODEL_ID);

  const updatedUser = await accCtrl.setTier(opId, 'u-normal', { membershipTier: 'DIAMOND' });
  assert.equal(updatedUser.membershipTier, 'DIAMOND');

  // Verify client sanitization strips provider/requestedProvider/resolvedModelId
  const sanitized = sanitizeDocumentForClient({ id: '1', provider: 'gemini:pro', requestedProvider: 'gemini', resolvedModelId: 'x' }, false);
  assert.equal(sanitized.provider, null);
  assert.equal(sanitized.requestedProvider, null);
  assert.equal('resolvedModelId' in sanitized, false);
});
