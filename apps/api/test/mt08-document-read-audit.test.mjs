import test from 'node:test';
import assert from 'node:assert/strict';
import { PatientData } from '../../../dist/patient-data.js';

test('MT-08: owner document read writes medical.document.read and activity log queries include it', async () => {
  const audits = [];
  let activityFilterActions = [];
  const tx = {
    patientProfile: { findUnique: async () => ({ id: 'pat-1' }) },
    $queryRaw: async () => [],
    document: {
      findFirst: async () => ({ objectKey: 'k1', sha256: 'abc', mimeType: 'image/jpeg' }),
    },
    auditEvent: {
      create: async ({ data }) => {
        audits.push(data);
        return { id: `a-${audits.length}` };
      },
      findMany: async ({ where }) => {
        activityFilterActions = where.action?.in ?? where.OR?.[0]?.action?.in ?? [];
        return audits.map((a, i) => ({ id: `a-${i + 1}`, action: a.action, createdAt: new Date() }));
      },
    },
  };
  const service = new PatientData({ $transaction: async (fn) => fn(tx) });
  service.storage.read = async () => Buffer.from([0xff, 0xd8]);

  await service.image('user-1', 'doc-1');
  assert.equal(audits.length, 1);
  assert.equal(audits[0].action, 'medical.document.read');
  assert.equal(audits[0].resourceId, 'doc-1');

  const events = await service.activity('user-1');
  assert.ok(activityFilterActions.includes('medical.document.read'));
  assert.ok(activityFilterActions.includes('medical.document.read.call_center'));
  assert.ok(activityFilterActions.includes('medical.document.read.doctor'));
  assert.equal(events[0].action, 'medical.document.read');
});
