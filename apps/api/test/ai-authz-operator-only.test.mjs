import test from 'node:test';
import assert from 'node:assert/strict';
import { ForbiddenException } from '@nestjs/common';
import { MedicalController } from '../../../dist/medical.controller.js';

function makeController(platformRole) {
  const user = { id: '00000000-0000-4000-8000-000000000001', platformRole, activatedAt: new Date() };
  const accounts = { current: async () => user };
  const patients = {
    documentQuota: async () => ({ used: 0, limit: 10 }),
    getAiConfig: async () => ({ hasPersonalKey: true, provider: 'gemini', model: 'gemini-2.5-flash' }),
    saveAiConfig: async () => ({ saved: true }),
    listAiQuestions: async () => ({ items: [{ id: 'q1', question: 'test', answer: 'ok', model: 'gemini-2.5-flash' }], quota: { dailyLimit: 10 }, availableModels: [{ id: 'm1', name: 'Gemini' }], savedConfig: { hasPersonalKey: true } }),
    askAiAboutReports: async (_uid, _q, _doc, aiModelId, usePersonalKey) => ({
      id: 'q2', answer: 'ok', model: aiModelId || 'gemini-2.5-flash', usedPersonalKey: Boolean(usePersonalKey),
    }),
    scoped: async (_uid, fn) => fn({
      document: { count: async () => 0 },
      aiQuestion: { count: async () => 0 },
    }, '00000000-0000-4000-8000-000000000002'),
  };
  const db = {
    aiModel: {
      findMany: async () => [{
        id: 'm1', name: 'Gemini Flash', provider: 'gemini', modelId: 'gemini-2.5-flash',
        endpointUrl: null, fileSizeBytes: null, sha256: null, isDefault: true,
      }],
    },
    subscription: { findFirst: async () => null },
    membership: { findFirst: async () => null },
  };
  return new MedicalController(db, accounts, patients, {});
}

test('USER cannot access /ai-config or /mobile-models and receives no model names', async () => {
  const ctrl = makeController('USER');
  const id = { sub: 'u1' };

  await assert.rejects(() => ctrl.aiConfig(id), ForbiddenException);
  await assert.rejects(() => ctrl.saveAiConfig(id, {}), ForbiddenException);
  await assert.rejects(() => ctrl.mobileModels(id), ForbiddenException);

  const opts = await ctrl.processingOptions(id);
  assert.deepEqual(opts.models, []);

  const history = await ctrl.aiQuestions(id);
  assert.equal(history.items[0].model, null); assert.deepEqual(history.availableModels, []); assert.equal(history.savedConfig, null);
});

test('OPERATOR retains full access to /ai-config, /mobile-models, and model metadata', async () => {
  const ctrl = makeController('OPERATOR');
  const id = { sub: 'op1' };

  const cfg = await ctrl.aiConfig(id);
  assert.equal(cfg.hasPersonalKey, true);

  const saved = await ctrl.saveAiConfig(id, {});
  assert.equal(saved.saved, true);

  const mobile = await ctrl.mobileModels(id);
  assert.equal(mobile.length, 1);

  const history = await ctrl.aiQuestions(id);
  assert.equal(history.items[0].model, 'gemini-2.5-flash'); assert.equal(history.availableModels.length, 1);
});
