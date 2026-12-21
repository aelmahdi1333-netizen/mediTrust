import test from 'node:test';
import assert from 'node:assert/strict';
import { ConflictException } from '@nestjs/common';
import { parseOcrOutput, ocrOutputShape } from '../../../dist/ocr-output.js';
import { PatientData } from '../../../dist/patient-data.js';

test('MT-02(a): ocrOutputShape requests detectedType, detectedTypeConfidence, and detectedTypeEvidence', () => {
  const schema = ocrOutputShape('LAB_REPORT');
  assert.ok(schema.required.includes('detectedType'));
  assert.ok(schema.required.includes('detectedTypeConfidence'));
  assert.ok(schema.required.includes('detectedTypeEvidence'));
});

test('MT-02(d): parseOcrOutput drops form-label titles and empty rows and reports droppedRowCount', () => {
  const payload = JSON.stringify({
    detectedType: 'DISCHARGE_SUMMARY',
    detectedTypeConfidence: 'high',
    detectedTypeEvidence: 'Hospital Discharge Summary — Admitted 2026-12-01',
    rows: [
      { title: 'Name', details: { admissionDate: 'Ahmed Ali', dischargeDate: null, procedures: null, dischargeMedications: null } },
      { title: 'Date', details: { admissionDate: '2026-12-01', dischargeDate: null, procedures: null, dischargeMedications: null } },
      { title: 'Patient ID:', details: { admissionDate: '12345', dischargeDate: null, procedures: null, dischargeMedications: null } },
      { title: 'Blank row', details: { admissionDate: null, dischargeDate: null, procedures: null, dischargeMedications: null } },
      {
        title: 'Acute appendicitis',
        details: {
          admissionDate: '2026-12-01',
          dischargeDate: '2026-12-04',
          procedures: 'Appendectomy',
          dischargeMedications: 'Augmentin 1g',
        },
      },
    ],
  });
  const parsed = parseOcrOutput('LAB_REPORT', payload);
  assert.equal(parsed.detectedType, 'DISCHARGE_SUMMARY');
  assert.equal(parsed.detectedTypeConfidence, 'high');
  assert.equal(parsed.detectedTypeEvidence, 'Hospital Discharge Summary — Admitted 2026-12-01');
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0].title, 'Acute appendicitis');
  assert.equal(parsed.droppedRowCount, 4);
  assert.equal(parsed.readFailed, undefined);
});

test('MT-02(e): parseOcrOutput flags readFailed when more than half the rows are empty', () => {
  const payload = JSON.stringify({
    detectedType: 'LAB_REPORT',
    detectedTypeConfidence: 'low',
    detectedTypeEvidence: null,
    rows: [
      { title: null, details: { value: null, unit: null, range: null, flag: null } },
      { title: '', details: { value: null, unit: null, range: null, flag: null } },
      { title: 'Hemoglobin', details: { value: '13.2', unit: 'g/dL', range: null, flag: null } },
    ],
  });
  const parsed = parseOcrOutput('LAB_REPORT', payload);
  assert.equal(parsed.readFailed, true);
  assert.ok(parsed.notes.includes('READ_FAILED_LOW_QUALITY'));
});

test('MT-02(b)(c): approval is blocked in NEEDS_TYPE_CONFIRMATION until confirmed, and changing type requeues extraction', async () => {
  const state = {
    doc: {
      id: 'doc-mt02',
      kind: 'LAB_REPORT',
      status: 'NEEDS_TYPE_CONFIRMATION',
      mimeType: 'image/jpeg',
      createdAt: new Date(),
      version: 2,
      draft: { detectedType: 'DISCHARGE_SUMMARY', detectedTypeEvidence: 'Discharge Summary', rows: [] },
      provider: 'gemini',
      requestedProvider: 'gemini',
    },
    audits: [],
  };
  const tx = {
    patientProfile: { findUnique: async () => ({ id: 'patient-1' }) },
    $queryRaw: async () => [{ locked: 1 }],
    document: {
      findFirst: async () => ({ ...state.doc }),
      updateMany: async ({ where, data }) => {
        if (state.doc.version === where.version && where.status.in.includes(state.doc.status)) {
          state.doc = {
            ...state.doc,
            ...data,
            version: state.doc.version + (data.version?.increment ?? 0),
          };
          return { count: 1 };
        }
        return { count: 0 };
      },
      findUniqueOrThrow: async () => ({ ...state.doc }),
    },
    medicalEntry: { createMany: async () => ({ count: 0 }) },
    auditEvent: {
      create: async ({ data }) => {
        state.audits.push(data);
        return { id: `a-${state.audits.length}` };
      },
    },
  };
  const service = new PatientData({ $transaction: async (fn) => fn(tx) });

  await assert.rejects(
    () => service.review('user-1', 'doc-mt02', 2, [{ kind: 'CONDITION', title: 'Appendicitis', details: {} }], 'DISCHARGE_SUMMARY'),
    (err) => err instanceof ConflictException,
  );

  const requeued = await service.confirmDocumentType('user-1', 'doc-mt02', 2, 'DISCHARGE_SUMMARY', true);
  assert.equal(requeued.status, 'QUEUED');
  assert.equal(requeued.version, 3);
  assert.equal(requeued.draft.requestedType, 'DISCHARGE_SUMMARY');
  assert.equal(requeued.forcedDocumentType, 'DISCHARGE_SUMMARY');
  assert.equal(state.audits.at(-1)?.action, 'medical.document.reprocessed');
});
