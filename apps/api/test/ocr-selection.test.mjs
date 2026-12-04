import 'reflect-metadata';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { ExtractionWorker } from '../../../dist/extraction.js';
import { availableOcrProviders, defaultOcrProvider, selectOcrProvider } from '../../../dist/ocr-policy.js';
import { PatientData } from '../../../dist/patient-data.js';
import { PrivateImages, sha256 } from '../../../dist/storage.js';

function configure(context, settings) {
  const previous = Object.fromEntries(Object.keys(settings).map((name) => [name, process.env[name]]));
  Object.assign(process.env, settings);
  context.after(() => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
}

test('production requires an explicit eligible selection and consent for external document processing', (context) => {
  configure(context, {
    NODE_ENV: 'production', OCR_PROVIDER: 'openai', OCR_AVAILABLE_PROVIDERS: 'local,openai,claude',
    OCR_EXTERNAL_APPROVED: 'false',
  });
  assert.deepEqual(availableOcrProviders(), ['manual', 'local']);
  assert.deepEqual(selectOcrProvider(undefined, undefined), { provider: 'manual', explicit: false, externalConsentAt: null });
  assert.throws(() => selectOcrProvider('openai', '1'), { status: 400 });
  process.env.OCR_EXTERNAL_APPROVED = 'true';
  assert.deepEqual(availableOcrProviders(), ['manual', 'local', 'openai', 'claude']);
  assert.throws(() => selectOcrProvider('openai', undefined), { status: 400 });
  assert.throws(() => selectOcrProvider('claude', '0'), { status: 400 });
  assert.throws(() => selectOcrProvider('mock', undefined), { status: 400 });
  assert.equal(selectOcrProvider('local', undefined).externalConsentAt, null);
  assert.ok(selectOcrProvider('claude', '1').externalConsentAt instanceof Date);
});

test('worker handles legacy jobs manually and never switches selected providers', async (context) => {
  const dir = await mkdtemp(join(tmpdir(), 'medical-ocr-selection-'));
  context.after(() => rm(dir, { recursive: true, force: true }));
  configure(context, {
    NODE_ENV: 'test', OCR_PROVIDER: 'mock', OCR_AVAILABLE_PROVIDERS: 'local,openai', OCR_EXTERNAL_APPROVED: 'true',
    PRIVATE_S3_BUCKET: '', PRIVATE_UPLOAD_DIR: dir, OPENAI_OCR_MODEL: 'demo-vision', OPENAI_API_KEY: 'test-placeholder',
    OLLAMA_OCR_URL: 'http://ollama:11434/api/chat', OLLAMA_OCR_MODEL: 'local-vision',
  });
  const bytes = Buffer.from('synthetic verified image bytes');
  const digest = sha256(bytes);
  const folder = '21212121-2121-4121-8121-212121212121';
  const objectKey = `${folder}/PRESCRIPTION/${digest}.jpg`;
  await new PrivateImages().save(objectKey, bytes);
  const jobs = [
    { requestedProvider: null, externalConsentAt: null },
    { requestedProvider: 'openai', externalConsentAt: null },
    { requestedProvider: 'local', externalConsentAt: null },
    { requestedProvider: 'openai', externalConsentAt: new Date() },
    { requestedProvider: 'openai', externalConsentAt: new Date() },
  ];
  const updates = [];
  const db = {
    $executeRaw: async () => {},
    $queryRaw: async () => [{ ...jobs.shift(), id: folder, kind: 'PRESCRIPTION', objectKey, sha256: digest, attempts: 1 }],
    document: { updateMany: async ({ data }) => { updates.push(data); } },
  };
  const worker = new ExtractionWorker(db);
  const fetch = context.mock.method(globalThis, 'fetch', async (target) => {
    if (target === 'https://api.openai.com/v1/responses') {
      const text = JSON.stringify({ rows: [{ title: 'Synthetic example', details: {
        strength: '1 mg', dose: null, frequency: null, duration: null,
      } }] });
      return Response.json({ status: 'completed', output: [{ content: [{ type: 'output_text', text }] }] });
    }
    assert.equal(String(target), 'http://ollama:11434/api/status');
    return Response.json({ cloud: { disabled: false } });
  });
  assert.equal(await worker.tick(), true);
  assert.deepEqual(updates[0].draft.notes, ['MANUAL_REVIEW_REQUIRED']);
  assert.equal(updates[0].provider, 'manual');
  assert.equal(await worker.tick(), true);
  assert.equal(updates[1].status, 'FAILED');
  assert.equal(fetch.mock.callCount(), 0);

  assert.equal(await worker.tick(), true);
  assert.equal(updates[2].status, 'QUEUED');
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(await worker.tick(), true);
  assert.equal(updates[3].status, 'REVIEW');
  assert.equal(updates[3].provider, 'openai:demo-vision');
  assert.equal(fetch.mock.callCount(), 2);
  process.env.OCR_EXTERNAL_APPROVED = 'false';
  assert.equal(await worker.tick(), true);
  assert.equal(updates[4].status, 'FAILED');
  assert.equal(fetch.mock.callCount(), 2);
});

test('operator-configured database OCR models extend available providers', (context) => {
  configure(context, {
    NODE_ENV: 'production', OCR_PROVIDER: 'manual', OCR_AVAILABLE_PROVIDERS: '', OCR_EXTERNAL_APPROVED: 'false',
  });
  assert.deepEqual(availableOcrProviders(['local', 'openai']), ['manual', 'local']);
  assert.equal(selectOcrProvider('local', undefined, ['local']).provider, 'local');
});

test('defaultOcrProvider prefers configured AI models and falls back cleanly to manual', () => {
  assert.equal(defaultOcrProvider(['manual', 'local', 'openai', 'gemini']), 'gemini');
  assert.equal(defaultOcrProvider(['manual', 'local', 'openai', 'claude'], 'claude'), 'claude');
  assert.equal(defaultOcrProvider(['manual', 'local', 'openai'], 'gemini'), 'openai');
  assert.equal(defaultOcrProvider(['manual', 'local']), 'local');
  assert.equal(defaultOcrProvider(['manual'], 'gemini'), 'manual');
});

test('PatientData.reprocessDocument switches between AI and manual and rejects PROCESSING/APPROVED', async () => {
  let stored = {
    id: '31313131-3131-4131-8131-313131313131',
    kind: 'PRESCRIPTION',
    status: 'REVIEW',
    mimeType: 'image/jpeg',
    createdAt: new Date(),
    version: 2,
    draft: { rows: [{ title: 'Amoxicillin', details: { dose: '500mg' } }] },
    provider: 'gemini:gemini-3.5-flash',
    requestedProvider: 'gemini',
  };
  const auditActions = [];
  let lastUpdate = null;
  const tx = {
    $queryRaw: async () => [],
    patientProfile: {
      findUnique: async () => ({ id: 'patient-1' }),
      createMany: async () => ({ count: 0 }),
      findUniqueOrThrow: async () => ({ id: 'patient-1' }),
    },
    document: {
      findFirst: async () => ({ ...stored }),
      updateMany: async ({ where, data }) => {
        if (where.version !== stored.version || !where.status.in.includes(stored.status)) return { count: 0 };
        lastUpdate = data;
        stored = {
          ...stored,
          status: data.status,
          requestedProvider: data.requestedProvider,
          provider: data.provider,
          version: stored.version + 1,
        };
        return { count: 1 };
      },
      findUniqueOrThrow: async () => ({ ...stored }),
    },
    auditEvent: {
      create: async ({ data }) => {
        auditActions.push(data.action);
        return { id: 'audit-1' };
      },
    },
  };
  const db = { $transaction: async (fn) => fn(tx) };
  const patients = new PatientData(db);

  // Switch AI -> manual
  const switchedManual = await patients.reprocessDocument('user-1', stored.id, {
    provider: 'manual',
    explicit: true,
    externalConsentAt: null,
  });
  assert.equal(switchedManual.status, 'REVIEW');
  assert.equal(switchedManual.requestedProvider, 'manual');
  assert.equal(switchedManual.provider, 'manual');
  assert.equal(lastUpdate.externalConsentAt, null);
  assert.equal(auditActions[0], 'medical.document.reprocessed');

  // Switch manual -> gemini AI
  const consentTime = new Date();
  const switchedAi = await patients.reprocessDocument('user-1', stored.id, {
    provider: 'gemini',
    explicit: true,
    externalConsentAt: consentTime,
  });
  assert.equal(switchedAi.status, 'QUEUED');
  assert.equal(switchedAi.requestedProvider, 'gemini');
  assert.equal(switchedAi.provider, null);
  assert.equal(lastUpdate.externalConsentAt, consentTime);

  // Reject PROCESSING and APPROVED with 409
  stored.status = 'PROCESSING';
  await assert.rejects(
    () => patients.reprocessDocument('user-1', stored.id, { provider: 'manual', explicit: true, externalConsentAt: null }),
    { status: 409 },
  );
  stored.status = 'APPROVED';
  await assert.rejects(
    () => patients.reprocessDocument('user-1', stored.id, { provider: 'manual', explicit: true, externalConsentAt: null }),
    { status: 409 },
  );
});
