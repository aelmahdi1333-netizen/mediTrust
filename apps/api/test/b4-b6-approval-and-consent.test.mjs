import test from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException } from '@nestjs/common';
import { MedicalController } from '../../../dist/medical.controller.js';
import { V2FeaturesController } from '../../../dist/v2-features.controller.js';

const USER_GOLD = '11111111-1111-4111-8111-111111111111';
const USER_OP = '22222222-2222-4222-8222-222222222222';
const DOC_ID = '33333333-3333-4333-8333-333333333333';
const PATIENT_ID = '44444444-4444-4444-8444-444444444444';
const MODEL_ID = '55555555-5555-4555-8555-555555555555';

test('B4: syncDocumentStatusFromReview creates MedicalEntry rows from canonical draft.rows', async () => {
  const createdEntries = [];
  const tx = {
    $queryRaw: async () => [],
    document: {
      findFirst: async () => ({
        id: DOC_ID,
        status: 'REVIEW',
        version: 2,
        kind: 'PRESCRIPTION',
        dependentId: null,
        draft: {
          rows: [
            { title: 'Amoxicillin 500mg', kind: 'MEDICATION', details: { dosage: '1 cap TID' } },
            { title: 'Paracetamol 500mg', kind: 'MEDICATION', details: { dosage: '1 tab PRN' } },
          ],
        },
      }),
      updateMany: async () => ({ count: 1 }),
    },
    medicalEntry: {
      create: async ({ data }) => {
        createdEntries.push(data);
        return { id: `entry-${createdEntries.length}` };
      },
    },
    auditEvent: { create: async () => ({}) },
  };

  const ctrl = new V2FeaturesController({}, {}, {}, {});
  const nextStatus = await ctrl.syncDocumentStatusFromReview(
    tx,
    { patientId: PATIENT_ID, documentId: DOC_ID, companyId: null },
    'VERIFIED',
    USER_OP,
  );
  assert.equal(nextStatus, 'APPROVED');
  assert.equal(createdEntries.length, 2);
  assert.equal(createdEntries[0].title, 'Amoxicillin 500mg');
  assert.equal(createdEntries[1].title, 'Paracetamol 500mg');
  assert.equal(createdEntries[0].documentId, DOC_ID);
});

test('B6: server rejects external AI upload and reprocess without explicit consent, and accepts with consent', async () => {
  const users = new Map([
    [USER_GOLD, { id: USER_GOLD, email: 'gold@test.local', platformRole: 'USER', membershipTier: 'GOLD', activatedAt: new Date(), disabledAt: null }],
    [USER_OP, { id: USER_OP, email: 'op@test.local', platformRole: 'OPERATOR', membershipTier: 'NORMAL', activatedAt: new Date(), disabledAt: null }],
  ]);

  let uploadedSelection = null;
  let reprocessedSelection = null;
  const db = {
    user: { findUniqueOrThrow: async ({ where }) => users.get(where.id) },
    membership: { findFirst: async () => ({ id: 'm1' }) },
    platformPolicy: {
      findUnique: async () => ({
        goldDailyDocumentLimit: 10,
        goldDailyQuestionLimit: 10,
        goldAiModelId: MODEL_ID,
        diamondAiModelId: MODEL_ID,
      }),
    },
    aiModel: {
      findUnique: async () => ({
        id: MODEL_ID,
        provider: 'gemini',
        modelId: 'gemini-3.5-flash',
        apiKeyEncrypted: 'enc-key',
        endpointUrl: null,
        enabled: true,
        isDefault: true,
        target: 'SERVER_OCR',
      }),
      findFirst: async () => ({
        id: MODEL_ID,
        provider: 'gemini',
        modelId: 'gemini-3.5-flash',
        apiKeyEncrypted: 'enc-key',
        endpointUrl: null,
        enabled: true,
        isDefault: true,
      }),
      findMany: async () => [{
        id: MODEL_ID,
        provider: 'gemini',
        modelId: 'gemini-3.5-flash',
        apiKeyEncrypted: 'enc-key',
        endpointUrl: null,
        enabled: true,
        isDefault: true,
        target: 'SERVER_OCR',
      }],
    },
  };
  const patients = {
    upload: async (_uid, _kind, _body, _mime, selection) => {
      uploadedSelection = selection;
      return { id: DOC_ID, status: 'QUEUED', provider: 'gemini:gemini-3.5-flash', externalConsentAt: selection.externalConsentAt };
    },
    reprocessDocument: async (_uid, _id, selection) => {
      reprocessedSelection = selection;
      return { id: DOC_ID, status: 'QUEUED', provider: 'gemini:gemini-3.5-flash', externalConsentAt: selection.externalConsentAt };
    },
  };
  const accounts = { current: async (id) => users.get(id.sub) };
  const ctrl = new MedicalController(db, accounts, patients, {});

  // Non-operator upload without consent -> 400 Arabic message
  await assert.rejects(
    () => ctrl.upload({ sub: USER_GOLD }, 'image/jpeg', { kind: 'PRESCRIPTION' }, Buffer.from([1, 2, 3])),
    (err) => err instanceof BadRequestException && err.message.includes('الموافقة'),
  );

  // Operator default-model upload without consent -> 400 Arabic message
  await assert.rejects(
    () => ctrl.upload({ sub: USER_OP }, 'image/jpeg', { kind: 'PRESCRIPTION' }, Buffer.from([1, 2, 3])),
    (err) => err instanceof BadRequestException && err.message.includes('الموافقة'),
  );

  // Non-operator reprocess without consent -> 400 Arabic message
  await assert.rejects(
    () => ctrl.reprocessDocument({ sub: USER_GOLD }, DOC_ID, { consent: false }),
    (err) => err instanceof BadRequestException && err.message.includes('الموافقة'),
  );

  // Operator default-model reprocess without consent -> 400 Arabic message
  await assert.rejects(
    () => ctrl.reprocessDocument({ sub: USER_OP }, DOC_ID, { consent: false }),
    (err) => err instanceof BadRequestException && err.message.includes('الموافقة'),
  );

  // With explicit consent -> succeeds and records externalConsentAt timestamp, no model leaked to Gold user
  const up = await ctrl.upload({ sub: USER_GOLD }, 'image/jpeg', { kind: 'PRESCRIPTION', consent: '1' }, Buffer.from([1, 2, 3]));
  assert.ok(uploadedSelection?.externalConsentAt instanceof Date);
  assert.equal(up.provider, null);

  const rp = await ctrl.reprocessDocument({ sub: USER_GOLD }, DOC_ID, { consent: true });
  assert.ok(reprocessedSelection?.externalConsentAt instanceof Date);
  assert.equal(rp.provider, null);
});
