import 'reflect-metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { isGoogleEmail } from '../../../dist/app.js';
import { AccountController } from '../../../dist/account.controller.js';
import { V2FeaturesController } from '../../../dist/v2-features.controller.js';
import { generateJoinCode, validateCompanyCode } from '../../../dist/companies.js';
import { encryptModelApiKey, decryptModelApiKey } from '../../../dist/model-secrets.js';
import { claudeExtraction, claudeReportQa, geminiExtraction, geminiReportQa, openAiReportQa } from '../../../dist/ocr-adapters.js';
import { safeDocument } from '../../../dist/storage.js';
import { buildLabTrends, deterministicDrugWarnings, parseArabicNumber, parseReferenceRange } from '../../../dist/v2-helpers.js';

const image = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);

test('encryptModelApiKey round-trips and detects tampering', (context) => {
  const prev = process.env.AI_MODEL_KEY;
  process.env.AI_MODEL_KEY = 'unit-test-secret-key-32-bytes-long!!';
  context.after(() => {
    if (prev === undefined) delete process.env.AI_MODEL_KEY;
    else process.env.AI_MODEL_KEY = prev;
  });

  const cipher = encryptModelApiKey('sk-demo-key-1234567890');
  assert.notEqual(cipher, 'sk-demo-key-1234567890');
  assert.equal(decryptModelApiKey(cipher), 'sk-demo-key-1234567890');
  assert.throws(() => decryptModelApiKey(cipher.slice(0, -2) + 'AA'));
});

test('geminiExtraction sends x-goog-api-key header and validates JSON schema output', async (context) => {
  const rows = [{ title: 'Hemoglobin', details: { value: '13.4', unit: 'g/dL', range: '12-16' } }];
  const mockFetch = context.mock.method(globalThis, 'fetch', (url, init) => {
    assert.match(String(url), /generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-2\.5-flash:generateContent$/);
    assert.equal(init.headers['x-goog-api-key'], 'demo-gemini-key');
    assert.equal(init.redirect, 'error');
    return Response.json({
      candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ rows }) }] } }],
    });
  });

  const result = await geminiExtraction('gemini-2.5-flash', 'demo-gemini-key', 'LAB_REPORT', image);
  assert.deepEqual(result.rows, rows);
  assert.equal(mockFetch.mock.callCount(), 1);
});

test('report Q&A adapters work for Gemini, OpenAI, and Claude', async (context) => {
  const mockFetch = context.mock.method(globalThis, 'fetch', (url) => {
    const target = String(url);
    if (target.includes('generativelanguage.googleapis.com')) {
      return Response.json({
        candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'إجابة Gemini' }] } }],
      });
    }
    if (target.includes('api.openai.com')) {
      return Response.json({
        status: 'completed',
        output: [{ content: [{ type: 'output_text', text: 'إجابة OpenAI' }] }],
      });
    }
    return Response.json({
      stop_reason: 'end_turn',
      content: [{ type: 'text', text: 'إجابة Claude' }],
    });
  });

  assert.equal(await geminiReportQa('gemini-2.5-flash', 'k1', 'سؤال؟', 'سياق'), 'إجابة Gemini');
  assert.equal(await openAiReportQa('gpt-4.1-mini', 'k2', 'سؤال؟', 'سياق'), 'إجابة OpenAI');
  assert.equal(await claudeReportQa('claude-sonnet', 'k3', 'سؤال؟', 'سياق'), 'إجابة Claude');
  assert.equal(mockFetch.mock.callCount(), 3);
});

test('generateJoinCode produces high-entropy MT-XXXX-XXXX codes and validateCompanyCode enforces active codes', async () => {
  const seen = new Set();
  for (let i = 0; i < 20; i += 1) {
    const code = generateJoinCode();
    assert.match(code, /^MT-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    seen.add(code);
  }
  assert.equal(seen.size, 20);

  const validInviteToken = 'a'.repeat(43);
  const validInviteHash = createHash('sha256').update(validInviteToken).digest('hex');
  const fakeDb = {
    company: {
      async findFirst({ where }) {
        if (where.joinCode === 'MT-ABCD-2345' && where.status === 'ACTIVE') {
          return { id: 'comp-1', name: 'شركة اختبار', status: 'ACTIVE', joinCode: 'MT-ABCD-2345' };
        }
        return null;
      },
    },
    invitation: {
      async findUnique({ where }) {
        if (where.tokenHash === validInviteHash) {
          return {
            id: 'inv-1',
            email: 'member@co.test',
            role: 'MEMBER',
            consumedAt: null,
            revokedAt: null,
            expiresAt: new Date(Date.now() + 60_000),
            company: { id: 'comp-1', name: 'شركة اختبار', status: 'ACTIVE', joinCode: 'MT-ABCD-2345' },
          };
        }
        return null;
      },
    },
  };

  const byJoin = await validateCompanyCode(fakeDb, ' mt-abcd-2345 ');
  assert.equal(byJoin?.kind, 'join_code');
  assert.equal(byJoin?.company.id, 'comp-1');

  const byInvite = await validateCompanyCode(fakeDb, validInviteToken, 'member@co.test');
  assert.equal(byInvite?.kind, 'invitation');
  assert.equal(byInvite?.invitation.id, 'inv-1');

  assert.equal(await validateCompanyCode(fakeDb, validInviteToken, 'other@co.test'), null);
  assert.equal(await validateCompanyCode(fakeDb, 'MT-INVALID-9999'), null);
  assert.equal(await validateCompanyCode(fakeDb, ''), null);
});

test('geminiExtraction falls back from retired 2.5 or 503 model to gemini-3.5-flash and ignores thought parts', async (context) => {
  const rows = [{ title: 'Suprax', details: { strength: '100mg', dose: '2.5ml', frequency: '12h', duration: null } }];
  let calls = 0;
  context.mock.method(globalThis, 'fetch', (url) => {
    calls += 1;
    if (String(url).includes('gemini-2.5-flash')) {
      return new Response(JSON.stringify({ error: { code: 404, message: 'retired' } }), { status: 404 });
    }
    assert.match(String(url), /gemini-3\.5-flash:generateContent$/);
    return Response.json({
      candidates: [{
        finishReason: 'STOP',
        content: {
          parts: [
            { thought: true, text: 'internal reasoning' },
            { text: JSON.stringify({ rows }) },
          ],
        },
      }],
    });
  });

  const result = await geminiExtraction('gemini-2.5-flash', 'demo-key', 'PRESCRIPTION', image);
  assert.deepEqual(result.rows, rows);
  assert.equal(calls, 2);
});

test('safeDocument validates PDF headers up to 10 MB and rejects corrupt PDFs', async () => {
  const validPdf = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF');
  const accepted = await safeDocument(validPdf, 'application/pdf');
  assert.equal(accepted.mimeType, 'application/pdf');
  assert.equal(accepted.ext, 'pdf');
  assert.equal(accepted.bytes.equals(validPdf), true);

  await assert.rejects(() => safeDocument(Buffer.from('NOT-A-PDF-HEADER'), 'application/pdf'));
  await assert.rejects(() => safeDocument(Buffer.alloc(10 * 1024 * 1024 + 5, 0x25), 'application/pdf'));
});

test('claudeExtraction sends x-api-key + anthropic-version headers and PDF document blocks', async (context) => {
  const rows = [{ title: 'HbA1c', details: { value: '6.1', unit: '%', range: '4.0-5.6' } }];
  const pdf = Buffer.from('%PDF-1.4\n%%EOF');
  context.mock.method(globalThis, 'fetch', (url, init) => {
    assert.match(String(url), /api\.anthropic\.com\/v1\/messages$/);
    assert.equal(init.headers.get('x-api-key'), 'sk-ant-demo');
    assert.equal(init.headers.get('anthropic-version'), '2023-06-01');
    const body = JSON.parse(init.body);
    assert.equal(body.messages[0].content[0].type, 'document');
    assert.equal(body.messages[0].content[0].source.media_type, 'application/pdf');
    return Response.json({
      stop_reason: 'end_turn',
      content: [{ type: 'text', text: JSON.stringify({ rows }) }],
    });
  });

  const out = await claudeExtraction('claude-sonnet-4-5', 'sk-ant-demo', 'LAB_REPORT', pdf, 'application/pdf');
  assert.deepEqual(out.rows, rows);
});

test('lab trends parser handles Arabic numerals, ranges, and drug interaction checks', () => {
  assert.equal(parseArabicNumber('١٣٫٥ mg/dL'), 13.5);
  assert.deepEqual(parseReferenceRange('70 - 110 mg/dL'), { min: 70, max: 110 });
  assert.deepEqual(parseReferenceRange('< 5.7'), { min: null, max: 5.7 });

  const series = buildLabTrends([
    { id: '1', title: 'HbA1c', details: { value: '6.8', unit: '%', range: '4.0-5.6' }, occurredOn: new Date('2026-01-01'), createdAt: new Date('2026-01-01') },
    { id: '2', title: 'hba1c', details: { value: '5.4', unit: '%', range: '4.0-5.6' }, occurredOn: new Date('2026-06-01'), createdAt: new Date('2026-06-01') },
  ]);
  assert.equal(series.length, 1);
  assert.equal(series[0].points.length, 2);
  assert.equal(series[0].points[0].status, 'HIGH');
  assert.equal(series[0].points[1].status, 'NORMAL');

  const warnings = deterministicDrugWarnings(['Penicillin'], ['Aspirin 100mg'], 'Penicillin V');
  assert.ok(warnings.some((w) => w.severity === 'HIGH'));
});

test('isGoogleEmail enforces Google/Gmail domains for self-registered users', () => {
  assert.equal(isGoogleEmail('patient@gmail.com'), true);
  assert.equal(isGoogleEmail('User.Name@GOOGLEMAIL.COM '), true);
  assert.equal(isGoogleEmail('person@yahoo.com'), false);
  assert.equal(isGoogleEmail('fake@notgmail.com'), false);
});

test('AccountController.createModel normalizes fields, encrypts API keys, and resets cross-provider default', async (context) => {
  const prev = process.env.AI_MODEL_KEY;
  process.env.AI_MODEL_KEY = 'unit-test-secret-key-32-bytes-long!!';
  context.after(() => {
    if (prev === undefined) delete process.env.AI_MODEL_KEY;
    else process.env.AI_MODEL_KEY = prev;
  });

  let clearedDefaultWhere = null;
  let lastCreatedData = null;
  const tx = {
    aiModel: {
      updateMany: async ({ where }) => {
        clearedDefaultWhere = where;
        return { count: 1 };
      },
      create: async ({ data }) => {
        lastCreatedData = data;
        return {
          id: '41414141-4141-4141-8141-414141414141',
          ...data,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
      },
    },
    auditEvent: {
      create: async () => ({ id: 'audit-1' }),
    },
  };
  const fakeDb = { $transaction: async (fn) => fn(tx) };
  const fakeAccounts = {
    current: async () => ({ id: 'op-1', platformRole: 'OPERATOR', email: 'admin@email.com' }),
  };
  const controller = new AccountController(fakeDb, fakeAccounts, {});
  const identity = {
    subject: 'op-sub',
    email: 'admin@email.com',
    name: 'Admin',
    mfa: true,
    authTime: Math.floor(Date.now() / 1000) - 30,
    issuedAt: Math.floor(Date.now() / 1000) - 30,
  };

  // Cloud SERVER_OCR with isDefault=true must clear default across ALL SERVER_OCR models (not just same provider)
  // and ignore stray endpointUrl cleanly.
  const createdCloud = await controller.createModel(identity, {
    name: 'ChatGPT 4.1 Mini',
    target: 'SERVER_OCR',
    provider: 'openai',
    modelId: 'gpt-4.1-mini',
    apiKey: 'sk-test-1234567890',
    endpointUrl: 'https://ignored.example.com',
    isDefault: true,
  });
  assert.deepEqual(clearedDefaultWhere, { target: 'SERVER_OCR', isDefault: true });
  assert.equal(createdCloud.hasApiKey, true);
  assert.equal(createdCloud.endpointUrl, null);
  assert.equal(decryptModelApiKey(lastCreatedData.apiKeyEncrypted), 'sk-test-1234567890');

  // MOBILE_GGUF auto-appends .gguf and ignores stray apiKey/provider
  const createdMobile = await controller.createModel(identity, {
    name: 'Qwen 1.7B',
    target: 'MOBILE_GGUF',
    provider: 'gemini',
    modelId: 'qwen3-1.7b-q4',
    apiKey: 'sk-should-be-ignored',
  });
  assert.equal(createdMobile.modelId, 'qwen3-1.7b-q4.gguf');
  assert.equal(createdMobile.provider, null);
  assert.equal(createdMobile.hasApiKey, false);
});

test('V2FeaturesController issues permanent reusable Clinic QR codes and only changes them on rotate', async (context) => {
  const prev = process.env.AI_MODEL_KEY;
  process.env.AI_MODEL_KEY = 'unit-test-secret-key-32-bytes-long!!';
  context.after(() => {
    if (prev === undefined) delete process.env.AI_MODEL_KEY;
    else process.env.AI_MODEL_KEY = prev;
  });

  const passes = [];
  const tx = {
    $queryRaw: async () => [],
    clinicAccessPass: {
      findFirst: async ({ where }) => {
        const list = passes
          .filter((p) => p.patientId === where.patientId && p.revokedAt === null)
          .filter((p) => (where.expiresAt === null ? p.expiresAt === null : true))
          .filter((p) => (where.tokenEncrypted?.not === null ? p.tokenEncrypted !== null : true));
        return list.length ? { ...list[list.length - 1] } : null;
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const p of passes) {
          if (p.patientId === where.patientId && p.revokedAt === null) {
            p.revokedAt = data.revokedAt;
            count += 1;
          }
        }
        return { count };
      },
      create: async ({ data }) => {
        const row = { ...data, revokedAt: null, usedAt: null, createdAt: new Date() };
        passes.push(row);
        return { ...row };
      },
      update: async ({ where, data }) => {
        const row = passes.find((p) => p.id === where.id);
        Object.assign(row, data);
        return { ...row };
      },
    },
    medicalEntry: { findMany: async () => [] },
    auditEvent: { create: async () => ({ id: 'audit-1' }) },
    notification: { create: async () => ({ id: 'notif-1' }) },
  };
  const fakeDb = {
    $transaction: async (fn) => fn(tx),
    membership: {
      findFirst: async () => ({ companyId: 'hosp-1', company: { name: 'مستشفى الشفاء' } }),
    },
    clinicAccessPass: {
      findUnique: async ({ where }) => {
        const found = passes.find((p) => p.tokenHash === where.tokenHash);
        if (!found) return null;
        return {
          ...found,
          patient: {
            user: { id: 'user-1', displayName: 'أحمد المريض', email: 'ahmed@gmail.com', disabledAt: null },
          },
        };
      },
    },
  };
  const fakeAccounts = {
    current: async (id) => ({ id: id.subject, email: id.email, displayName: id.name, activatedAt: new Date() }),
  };
  const fakePatients = {
    scoped: async (_userId, fn) => fn(tx, 'patient-1'),
  };
  const ctrl = new V2FeaturesController(fakeDb, fakeAccounts, fakePatients);
  const patientIdentity = { subject: 'user-1', email: 'ahmed@gmail.com', name: 'أحمد' };
  const doctorIdentity = { subject: 'doc-1', email: 'doc@hosp.com', name: 'طارق' };

  const first = await ctrl.createClinicQr(patientIdentity, {});
  assert.equal(first.expiresAt, null);
  assert.equal(first.permanent, true);
  assert.ok(first.token.length >= 24);

  // Calling again without rotate returns the EXACT SAME permanent token (printed card stays valid!)
  const second = await ctrl.createClinicQr(patientIdentity, {});
  assert.equal(second.token, first.token);

  // GET /me/clinic-qr retrieves the exact same decrypted token across sessions
  const current = await ctrl.currentClinicQr(patientIdentity);
  assert.equal(current.active, true);
  assert.equal(current.permanent, true);
  assert.equal(current.pass.token, first.token);

  // Doctor can open a permanent pass (expiresAt === null)
  const opened = await ctrl.openClinicQr(doctorIdentity, { token: first.qrPayload });
  assert.equal(opened.patient.email, 'ahmed@gmail.com');
  assert.equal(opened.permanent, true);

  // Explicit rotate revokes old token and issues a new permanent token
  const rotated = await ctrl.createClinicQr(patientIdentity, { rotate: true });
  assert.notEqual(rotated.token, first.token);
  await assert.rejects(() => ctrl.openClinicQr(doctorIdentity, { token: first.qrPayload }), { status: 404 });
  const openedNew = await ctrl.openClinicQr(doctorIdentity, { token: rotated.qrPayload });
  assert.equal(openedNew.patient.email, 'ahmed@gmail.com');
});
