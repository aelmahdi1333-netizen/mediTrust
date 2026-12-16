import 'reflect-metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { claudeExtraction, localExtraction } from '../../../dist/ocr-adapters.js';
import { EXTRACTION_SCHEMA_VERSION, maxProviderResponseBytes, parseOcrOutput } from '../../../dist/ocr-output.js';

const image = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
const kind = 'LAB_REPORT';
const rows = [{ title: 'تحليل تجريبي', details: { value: '١٢٫٧', unit: 'غ/دل', range: null } }];
const text = JSON.stringify({ rows });
const endpoint = new URL('http://127.0.0.1:11434');

test('Claude sends a structured image request and validates the draft', async (context) => {
  const request = context.mock.method(globalThis, 'fetch', (url, init) => {
    assert.equal(url, 'https://api.anthropic.com/v1/messages');
    assert.equal(init.redirect, 'error');
    assert.equal(init.headers.get('x-api-key'), 'fixture-only-key');
    assert.equal(init.headers.get('anthropic-version'), '2023-06-01');
    const body = JSON.parse(init.body);
    assert.equal(body.model, 'fixture-claude');
    assert.equal(body.output_config.format.type, 'json_schema');
    assert.deepEqual(body.output_config.format.schema.properties.rows.items.properties.details.required, ['value', 'unit', 'range', 'flag']);
    assert.deepEqual(body.messages[0].content[0].source, { type: 'base64', media_type: 'image/jpeg', data: image.toString('base64') });
    return Response.json({ stop_reason: 'end_turn', content: [{ type: 'text', text }] });
  });
  assert.deepEqual((await claudeExtraction('fixture-claude', 'fixture-only-key', kind, image)).rows, rows);
  assert.equal(request.mock.callCount(), 1);
});

test('Claude refuses incomplete or oversized responses without retrying', async (context) => {
  const request = context.mock.method(globalThis, 'fetch', () => Response.json({
    stop_reason: 'max_tokens', content: [{ type: 'text', text }],
  }));
  await assert.rejects(claudeExtraction('fixture-claude', 'fixture-only-key', kind, image), /Incomplete Claude OCR result/);
  assert.equal(request.mock.callCount(), 1);

  request.mock.mockImplementation(() => new Response(Buffer.alloc(maxProviderResponseBytes + 1)));
  await assert.rejects(claudeExtraction('fixture-claude', 'fixture-only-key', kind, image), /exceeds size limit/);
  const invalidRows = [{ title: 'Invalid', details: { value: '2', unit: 'x', range: null, dose: '1' } }];
  request.mock.mockImplementation(() => Response.json({
    stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ rows: invalidRows }) }],
  }));
  await assert.rejects(claudeExtraction('fixture-claude', 'fixture-only-key', kind, image), /Invalid extracted/);
  assert.equal(request.mock.callCount(), 3);
});

test('Ollama checks cloud mode before sending the image and validates the local draft', async (context) => {
  const request = context.mock.method(globalThis, 'fetch', (url, init) => {
    assert.equal(url.origin, endpoint.origin);
    assert.equal(init.redirect, 'error');
    if (url.pathname === '/api/status') {
      assert.equal(init.body, undefined);
      return Response.json({ cloud: { disabled: true } });
    }
    assert.equal(url.pathname, '/api/chat');
    const body = JSON.parse(init.body);
    assert.equal(body.stream, false);
    assert.equal(body.format.type, 'object');
    assert.deepEqual(body.messages[1], { role: 'user', content: kind, images: [image.toString('base64')] });
    return Response.json({ done: true, done_reason: 'stop', message: { role: 'assistant', content: text } });
  });
  assert.deepEqual((await localExtraction(endpoint, 'fixture-vision', kind, image)).rows, rows);
  assert.deepEqual(request.mock.calls.map(({ arguments: args }) => args[0].pathname), ['/api/status', '/api/chat']);
});

test('Ollama never uploads to a service without explicit local-only status', async (context) => {
  let status = { cloud: { disabled: false } };
  const request = context.mock.method(globalThis, 'fetch', (url, init) => {
    assert.equal(url.pathname, '/api/status');
    assert.equal(init.body, undefined);
    return Response.json(status);
  });
  await assert.rejects(localExtraction(endpoint, 'fixture-vision', kind, image), /cloud features must be disabled/);
  status = {};
  await assert.rejects(localExtraction(endpoint, 'fixture-vision', kind, image), /cloud features must be disabled/);
  request.mock.mockImplementation((url) => {
    assert.equal(url.pathname, '/api/status');
    return new Response(null, { status: 404 });
  });
  await assert.rejects(localExtraction(endpoint, 'fixture-vision', kind, image), /request failed/);
  assert.equal(request.mock.callCount(), 3);
});

test('parseOcrOutput supports detectedType classification, schemaVersion, and per-field confidence', () => {
  const dischargePayload = JSON.stringify({
    detectedType: 'DISCHARGE_SUMMARY',
    rows: [{
      title: 'Acute appendicitis',
      details: {
        admissionDate: '2026-12-01',
        dischargeDate: '2026-12-04',
        procedures: 'Laparoscopic appendectomy',
        dischargeMedications: 'Augmentin 1g BID x5d',
      },
      fieldConfidence: {
        title: 'high',
        admissionDate: 'high',
        dischargeDate: 'high',
        procedures: 'medium',
        dischargeMedications: 'low',
      },
    }],
  });
  const parsed = parseOcrOutput('LAB_REPORT', dischargePayload);
  assert.equal(parsed.detectedType, 'DISCHARGE_SUMMARY');
  assert.equal(parsed.schemaVersion, EXTRACTION_SCHEMA_VERSION);
  assert.equal(parsed.rows[0].details.admissionDate, '2026-12-01');
  assert.equal(parsed.rows[0].fieldConfidence?.procedures, 'medium');

  assert.throws(() => parseOcrOutput('LAB_REPORT', JSON.stringify({
    detectedType: 'LAB_REPORT',
    rows: [{ title: 'CBC', details: { value: '12', admissionDate: '2026-12-01' } }],
  })), /Invalid extracted field/);
});

test('claudeExtraction autoClassify classifies discharge summary first and extracts with discharge schema', async (context) => {
  let call = 0;
  context.mock.method(globalThis, 'fetch', (_url, init) => {
    call += 1;
    const body = JSON.parse(init.body);
    if (call === 1) {
      assert.deepEqual(body.output_config.format.schema.required, ['detectedType']);
      return Response.json({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ detectedType: 'DISCHARGE_SUMMARY' }) }] });
    }
    assert.deepEqual(
      body.output_config.format.schema.properties.rows.items.properties.details.required,
      ['admissionDate', 'dischargeDate', 'procedures', 'dischargeMedications'],
    );
    return Response.json({
      stop_reason: 'end_turn',
      content: [{
        type: 'text',
        text: JSON.stringify({
          detectedType: 'DISCHARGE_SUMMARY',
          rows: [{
            title: 'Post-op recovery',
            details: { admissionDate: '2026-12-01', dischargeDate: '2026-12-03', procedures: 'Surgery', dischargeMedications: 'Painkiller' },
            fieldConfidence: { title: 'high', admissionDate: 'high', dischargeDate: 'high', procedures: 'medium', dischargeMedications: 'high' },
          }],
        }),
      }],
    });
  });
  const res = await claudeExtraction('fixture-claude', 'fixture-key', 'LAB_REPORT', image, 'image/jpeg', true);
  assert.equal(call, 2);
  assert.equal(res.detectedType, 'DISCHARGE_SUMMARY');
  assert.equal(res.rows[0].details.admissionDate, '2026-12-01');
});
