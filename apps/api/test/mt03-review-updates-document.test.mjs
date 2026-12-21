import test from 'node:test';
import assert from 'node:assert/strict';
import { V2FeaturesController } from '../../../dist/v2-features.controller.js';

function makeController(initialDocStatus = 'REVIEW') {
  const state = {
    doc: {
      id: 'doc-1',
      patientId: 'pat-1',
      status: initialDocStatus,
      version: 1,
      kind: 'PRESCRIPTION',
      draft: { items: [{ kind: 'MEDICATION', title: 'Amoxicillin 500mg', details: { dose: '500mg' } }] },
    },
    entries: [],
    review: {
      id: 'rev-1',
      patientId: 'pat-1',
      companyId: 'comp-1',
      documentId: 'doc-1',
      title: 'Rx #1',
      status: 'SUBMITTED',
      reviewerNote: null,
      reviewedBy: null,
      reviewedByRole: null,
      reviewedAt: null,
      patient: { userId: 'patient-user-1' },
    },
    audits: [],
    rlsPatientId: null,
  };

  const tx = {
    $queryRaw: async (_strings, patientId) => {
      state.rlsPatientId = patientId;
      return [];
    },
    prescriptionReviewRequest: {
      findFirst: async () => ({ ...state.review }),
      update: async ({ data }) => {
        state.review = { ...state.review, ...data };
        return {
          id: state.review.id,
          status: state.review.status,
          reviewerNote: state.review.reviewerNote,
          reviewedByRole: state.review.reviewedByRole,
          reviewedAt: state.review.reviewedAt,
        };
      },
    },
    document: {
      findFirst: async ({ where }) => (where.id === state.doc.id && where.patientId === state.doc.patientId ? { ...state.doc } : null),
      updateMany: async ({ where, data }) => {
        if (where.status?.not && state.doc.status === where.status.not) return { count: 0 };
        if (where.version !== undefined && where.version !== state.doc.version) return { count: 0 };
        if (where.id === state.doc.id && where.patientId === state.doc.patientId) {
          state.doc = {
            ...state.doc,
            status: data.status,
            version: state.doc.version + (data.version?.increment ?? 0),
          };
          return { count: 1 };
        }
        return { count: 0 };
      },
    },
    medicalEntry: {
      create: async ({ data }) => {
        state.entries.push(data);
        return { id: `entry-${state.entries.length}` };
      },
    },
    auditEvent: {
      create: async ({ data }) => {
        state.audits.push(data);
        return { id: `audit-${state.audits.length}` };
      },
    },
    notification: {
      create: async () => ({ id: 'notif-1' }),
    },
  };

  const db = {
    membership: {
      findMany: async () => [{ companyId: 'comp-1', role: 'CALL_CENTER', company: { id: 'comp-1', name: 'Co' } }],
    },
    $transaction: async (fn) => fn(tx),
  };
  const accounts = {
    current: async () => ({ id: 'agent-1', platformRole: 'USER', activatedAt: new Date() }),
  };

  const controller = new V2FeaturesController(db, accounts);
  return { controller, state };
}

test('MT-03: callCenterDecide VERIFIED moves Document.status to APPROVED in the same transaction and keeps review history', async () => {
  const { controller, state } = makeController('REVIEW');
  const res = await controller.callCenterDecide(
    { sub: 'sub-1' },
    'rev-1',
    { status: 'VERIFIED', reviewerNote: 'Verified against original Rx' },
  );

  assert.equal(state.rlsPatientId, 'pat-1');
  assert.equal(state.doc.status, 'APPROVED');
  assert.equal(state.doc.version, 2);
  assert.equal(state.review.reviewedBy, 'agent-1');
  assert.ok(state.review.reviewedAt instanceof Date);
  assert.equal(res.documentStatus, 'APPROVED');
  assert.equal(state.entries.length, 1);
  assert.equal(state.entries[0].documentId, 'doc-1');
  assert.equal(state.entries[0].title, 'Amoxicillin 500mg');
  assert.ok(state.audits.some((a) => a.action === 'medical.document.approved' && a.resourceId === 'doc-1'));
});

test('MT-03: callCenterDecide NEEDS_CLARIFICATION sets Document.status to NEEDS_INFO', async () => {
  const { controller, state } = makeController('REVIEW');
  const res = await controller.callCenterDecide(
    { sub: 'sub-1' },
    'rev-1',
    { status: 'NEEDS_CLARIFICATION', reviewerNote: 'Blurry dosage' },
  );

  assert.equal(state.doc.status, 'NEEDS_INFO');
  assert.equal(res.documentStatus, 'NEEDS_INFO');
});

test('MT-03: callCenterDecide CLOSED sets Document.status to REJECTED unless already APPROVED', async () => {
  const { controller, state } = makeController('REVIEW');
  await controller.callCenterDecide({ sub: 'sub-1' }, 'rev-1', { status: 'CLOSED', reviewerNote: 'Invalid file' });
  assert.equal(state.doc.status, 'REJECTED');

  const { controller: c2, state: s2 } = makeController('APPROVED');
  await c2.callCenterDecide({ sub: 'sub-1' }, 'rev-1', { status: 'CLOSED', reviewerNote: 'Closing ticket' });
  assert.equal(s2.doc.status, 'APPROVED', 'must not downgrade an already approved document');
});
