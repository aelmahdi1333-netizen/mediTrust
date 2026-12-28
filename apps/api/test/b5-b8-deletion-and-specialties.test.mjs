import test from 'node:test';
import assert from 'node:assert/strict';
import { ClinicDirectory } from '../../../dist/clinic-directory.js';
import { PatientData } from '../../../dist/patient-data.js';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const PATIENT_ID = '22222222-2222-4222-8222-222222222222';
const DOC_ID = '33333333-3333-4333-8333-333333333333';
const SHARE_ID = '44444444-4444-4444-8444-444444444444';
const DOC_KEY = `${PATIENT_ID}/PRESCRIPTION/${'a'.repeat(64)}.jpg`;
const SHARE_KEY = `${SHARE_ID}/PRESCRIPTION/${'a'.repeat(64)}.jpg`;

test('B5: deleteDocument removes linked shares, review requests, AI questions, medical entries, document row, and all storage files', async () => {
  const deleted = {
    shares: 0,
    reviews: 0,
    aiQuestions: 0,
    medicalEntries: 0,
    documents: 0,
    audits: [],
  };
  const removedKeys = [];

  const tx = {
    $queryRaw: async () => [],
    document: {
      findFirst: async () => ({ id: DOC_ID, objectKey: DOC_KEY, sha256: 'a'.repeat(64), kind: 'PRESCRIPTION' }),
      delete: async ({ where }) => { assert.equal(where.id, DOC_ID); deleted.documents += 1; return {}; },
    },
    documentShare: {
      findMany: async () => [{ id: SHARE_ID, objectKey: SHARE_KEY }],
      deleteMany: async ({ where }) => { assert.deepEqual(where.id.in, [SHARE_ID]); deleted.shares += 1; return { count: 1 }; },
    },
    prescriptionReviewRequest: {
      deleteMany: async ({ where }) => { assert.equal(where.documentId, DOC_ID); deleted.reviews += 1; return { count: 1 }; },
    },
    aiQuestion: {
      deleteMany: async ({ where }) => { assert.equal(where.documentId, DOC_ID); deleted.aiQuestions += 1; return { count: 1 }; },
    },
    medicalEntry: {
      deleteMany: async ({ where }) => { assert.equal(where.documentId, DOC_ID); deleted.medicalEntries += 1; return { count: 2 }; },
    },
    auditEvent: {
      create: async ({ data }) => { deleted.audits.push(data.action); return {}; },
    },
  };

  const patientData = new PatientData({}, {});
  patientData.scoped = async (_uid, fn) => fn(tx, PATIENT_ID);
  patientData.storage = { remove: async (key) => { removedKeys.push(key); } };

  const res = await patientData.deleteDocument(USER_ID, DOC_ID);
  assert.deepEqual(res, { deleted: true, id: DOC_ID });
  assert.equal(deleted.shares, 1);
  assert.equal(deleted.reviews, 1);
  assert.equal(deleted.aiQuestions, 1);
  assert.equal(deleted.medicalEntries, 1);
  assert.equal(deleted.documents, 1);
  assert.deepEqual(deleted.audits, ['medical.document.deleted']);
  assert.deepEqual(removedKeys.sort(), [DOC_KEY, SHARE_KEY].sort());
});

test('B8: specialties() uses a single aggregated GROUP BY CTE query with Specialty join and deduplicates empty dupes', async () => {
  const queries = [];
  const fakeRows = [
    { id: 'sp-1-empty', nameAr: 'باطنة', nameEn: 'Internal Medicine', doctorCount: 0 },
    { id: 'sp-1', nameAr: 'باطنة', nameEn: 'Internal Medicine', doctorCount: 4 },
    { id: 'sp-2', nameAr: 'أطفال', nameEn: 'Pediatrics', doctorCount: 0 },
  ];
  const tx = {
    $queryRaw: async (strings) => {
      const sql = Array.isArray(strings) ? strings.join(' ') : String(strings);
      queries.push(sql);
      return fakeRows;
    },
  };
  const dir = new ClinicDirectory({ $queryRaw: tx.$queryRaw });
  const all = await dir.specialties(undefined, tx);
  assert.equal(queries.length, 1);
  assert.ok(queries[0].includes('GROUP BY d."specialtyId"'));
  assert.ok(queries[0].includes('LEFT JOIN "Specialty" sp ON sp.id=d."specialtyId"'));
  assert.ok(queries[0].includes('LEFT JOIN counts'));
  assert.deepEqual(all.items.map((x) => x.id), ['sp-1', 'sp-2']);

  const filtered = await dir.specialties('prov-1', tx);
  assert.equal(queries.length, 2);
  assert.deepEqual(filtered.items.map((x) => x.id), ['sp-1']);
});
