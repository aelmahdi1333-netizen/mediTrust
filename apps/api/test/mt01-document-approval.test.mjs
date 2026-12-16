import test from 'node:test';
import assert from 'node:assert/strict';
import { ConflictException } from '@nestjs/common';
import { PatientData } from '../../../dist/patient-data.js';

function createMockDb(initialDoc) {
  const state = {
    doc: { ...initialDoc },
    entries: [],
    audits: [],
  };
  const tx = {
    patientProfile: {
      findUnique: async () => ({ id: 'patient-1' }),
    },
    $queryRaw: async () => [{ locked: 1 }],
    document: {
      findFirst: async ({ where }) =>
        where.id === state.doc.id && where.patientId === 'patient-1' ? { ...state.doc } : null,
      updateMany: async ({ where, data }) => {
        const statusOk = where.status.in.includes(state.doc.status);
        const versionOk = state.doc.version === where.version;
        if (where.id === state.doc.id && where.patientId === 'patient-1' && statusOk && versionOk) {
          state.doc = {
            ...state.doc,
            status: data.status,
            version: state.doc.version + (data.version?.increment ?? 0),
            ...(data.draft ? { draft: data.draft } : {}),
          };
          return { count: 1 };
        }
        return { count: 0 };
      },
      findUniqueOrThrow: async () => ({ ...state.doc }),
    },
    medicalEntry: {
      createMany: async ({ data }) => {
        state.entries.push(...data);
        return { count: data.length };
      },
    },
    auditEvent: {
      create: async ({ data }) => {
        state.audits.push(data);
        return { id: `audit-${state.audits.length}` };
      },
    },
  };
  const db = {
    $transaction: async (fn) => fn(tx),
  };
  return { db, state };
}

test('MT-01: approve writes entries in one transaction, bumps version, logs audit, and re-approving same version throws 409 Conflict', async () => {
  const { db, state } = createMockDb({
    id: 'doc-1',
    kind: 'PRESCRIPTION',
    status: 'REVIEW',
    mimeType: 'image/jpeg',
    createdAt: new Date(),
    version: 1,
    draft: { rows: [] },
    provider: 'gemini',
    requestedProvider: 'gemini',
  });
  const service = new PatientData(db);

  const approved = await service.review('user-1', 'doc-1', 1, [
    { kind: 'MEDICATION', title: 'Amoxicillin 500mg', details: { dose: '1 cap' } },
  ]);

  assert.equal(approved.status, 'APPROVED');
  assert.equal(approved.version, 2);
  assert.equal(state.entries.length, 1);
  assert.equal(state.entries[0].documentId, 'doc-1');
  assert.equal(state.entries[0].title, 'Amoxicillin 500mg');
  assert.equal(state.audits.at(-1)?.action, 'medical.document.approved');

  await assert.rejects(
    () =>
      service.review('user-1', 'doc-1', 1, [
        { kind: 'MEDICATION', title: 'Amoxicillin 500mg', details: { dose: '1 cap' } },
      ]),
    (err) => err instanceof ConflictException,
  );
  assert.equal(state.entries.length, 1, 'must not write duplicate entries on stale version conflict');
});

test('MT-01: reject marks document REJECTED with zero entries and logs audit', async () => {
  const { db, state } = createMockDb({
    id: 'doc-2',
    kind: 'LAB_REPORT',
    status: 'REVIEW',
    mimeType: 'image/jpeg',
    createdAt: new Date(),
    version: 0,
    draft: { rows: [] },
    provider: 'gemini',
    requestedProvider: 'gemini',
  });
  const service = new PatientData(db);

  const rejected = await service.review('user-1', 'doc-2', 0, null);
  assert.equal(rejected.status, 'REJECTED');
  assert.equal(rejected.version, 1);
  assert.equal(state.entries.length, 0);
  assert.equal(state.audits.at(-1)?.action, 'medical.document.rejected');
});
