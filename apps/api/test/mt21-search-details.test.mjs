import test from 'node:test';
import assert from 'node:assert/strict';
import { PatientData } from '../../../dist/patient-data.js';

test('MT-21: PatientData.entries search executes DB-level ILIKE on title and details::text with LIMIT 51 scoped to patientId', async () => {
  let sawSearchSql = false;
  let findManyCalled = false;
  const tx = {
    patientProfile: { findUnique: async () => ({ id: 'pat-1' }) },
    $queryRaw: async (strings, ...values) => {
      const sql = Array.isArray(strings) ? strings.join(' ') : String(strings);
      if (sql.includes('FROM "MedicalEntry"')) {
        sawSearchSql = true;
        assert.ok(sql.includes('ILIKE'));
        assert.ok(sql.includes('"details"::text'));
        assert.ok(sql.includes('LIMIT 51'));
        assert.ok(values.includes('pat-1'));
        assert.ok(values.includes('%augmentin%'));
        return [
          { id: 'e1', kind: 'CONDITION', title: 'Hospital Discharge', details: { dischargeMedications: 'Augmentin 1g BID' }, occurredOn: null, createdAt: new Date(), documentId: null, editedAt: null, archivedAt: null, version: 1 },
        ];
      }
      return [];
    },
    medicalEntry: {
      findMany: async () => {
        findManyCalled = true;
        return [];
      },
    },
    auditEvent: { create: async () => ({ id: 'a1' }) },
  };
  const svc = new PatientData({ $transaction: async (fn) => fn(tx) });
  const res = await svc.entries('u1', undefined, 'augmentin');
  assert.equal(sawSearchSql, true);
  assert.equal(findManyCalled, false, 'search must run in PostgreSQL instead of fetching 500 rows into JS');
  assert.equal(res.items.length, 1);
  assert.equal(res.items[0].id, 'e1');
});
