import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import { DoctorController } from '../../../dist/doctor.controller.js';
import { MedicalController } from '../../../dist/medical.controller.js';
import { PatientData } from '../../../dist/patient-data.js';
import { V2FeaturesController } from '../../../dist/v2-features.controller.js';

const DOCTOR_A = '11111111-1111-4111-8111-111111111111';
const DOCTOR_B = '22222222-2222-4222-8222-222222222222';
const PATIENT_LINKED = '33333333-3333-4333-8333-333333333333';
const PATIENT_UNLINKED = '44444444-4444-4444-8444-444444444444';
const GUEST_USER = '55555555-5555-4555-8555-555555555555';
const HOSPITAL_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const HOSPITAL_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const REVIEW_LEGACY = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const REVIEW_DOC_B = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const REVIEW_DOC_A = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

function makeIdentity(sub) {
  return { sub, email: `${sub}@example.com`, name: sub, mfa: true };
}

test('B1: doctor search masks emails, requires activation, and scopes to linked patients', async () => {
  const users = new Map([
    [DOCTOR_A, { id: DOCTOR_A, email: 'doca@hospital.test', displayName: 'Dr A', activatedAt: new Date(), disabledAt: null }],
    [DOCTOR_B, { id: DOCTOR_B, email: 'docb@hospital.test', displayName: 'Dr B', activatedAt: null, disabledAt: null }],
  ]);

  let capturedWhere = null;
  const db = {
    membership: {
      findMany: async ({ where }) =>
        where.userId === DOCTOR_A
          ? [{ id: 'm1', companyId: HOSPITAL_A, company: { id: HOSPITAL_A, name: 'Hospital A', type: 'HOSPITAL' } }]
          : [{ id: 'm2', companyId: HOSPITAL_B, company: { id: HOSPITAL_B, name: 'Hospital B', type: 'HOSPITAL' } }],
    },
    user: {
      findMany: async ({ where }) => {
        capturedWhere = where;
        return [{ id: PATIENT_LINKED, displayName: 'Patient One', email: 'secret.patient@example.com' }];
      },
    },
  };
  const accounts = { current: async (id) => users.get(id.sub) };
  const ctrl = new DoctorController(db, accounts);

  // Unactivated doctor -> 403 ACCOUNT_NOT_ACTIVATED
  await assert.rejects(
    () => ctrl.searchPatients(makeIdentity(DOCTOR_B), { q: 'patient' }),
    (err) => err instanceof ForbiddenException && err.getResponse().error === 'ACCOUNT_NOT_ACTIVATED',
  );

  // Activated doctor -> scoped query + masked email
  const rows = await ctrl.searchPatients(makeIdentity(DOCTOR_A), { q: 'patient' });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].email, 'se***@example.com');
  assert.ok(!JSON.stringify(rows).includes('secret.patient@example.com'));
  assert.ok(Array.isArray(capturedWhere.AND));
  const scopeClause = JSON.stringify(capturedWhere.AND[0]);
  assert.ok(scopeClause.includes(HOSPITAL_A));
  assert.ok(scopeClause.includes('doctorProfile'));
  assert.ok(scopeClause.includes('receivedDoctorSubmissions'));
});

test('B1: doctorDrugInteractions blocks unlinked doctor (403) and allows linked doctor', async () => {
  const users = new Map([
    [DOCTOR_A, { id: DOCTOR_A, email: 'doca@hospital.test', activatedAt: new Date(), disabledAt: null }],
    [DOCTOR_B, { id: DOCTOR_B, email: 'docb@hospital.test', activatedAt: null, disabledAt: null }],
    [PATIENT_LINKED, { id: PATIENT_LINKED, disabledAt: null, patientProfile: { id: 'prof-linked' } }],
    [PATIENT_UNLINKED, { id: PATIENT_UNLINKED, disabledAt: null, patientProfile: { id: 'prof-unlinked' } }],
  ]);

  const db = {
    membership: {
      findMany: async () => [{ companyId: HOSPITAL_A }],
    },
    user: {
      findUnique: async ({ where }) => users.get(where.id) ?? null,
    },
    $transaction: async (fn) => {
      const tx = {
        $queryRaw: async (strings, ...values) => {
          const sql = Array.isArray(strings) ? strings.join(' ') : String(strings);
          if (sql.includes('medical_lock_doctor_patient_access')) {
            const patientUid = values[1];
            return [{ allowed: patientUid === PATIENT_LINKED }];
          }
          return [];
        },
        $executeRaw: async () => 1,
      };
      return fn(tx);
    },
    aiModel: { findFirst: async () => null },
  };
  const patients = {
    scoped: async (_uid, fn) => fn({
      medicalEntry: {
        findMany: async () => [
          { kind: 'MEDICATION', title: 'Warfarin', details: {} },
          { kind: 'ALLERGY', title: 'Penicillin', details: {} },
        ],
      },
    }, 'prof-linked'),
  };
  const accounts = { current: async (id) => users.get(id.sub) };
  const ctrl = new V2FeaturesController(db, accounts, patients, {});

  // Unactivated doctor -> 403
  await assert.rejects(
    () => ctrl.doctorDrugInteractions(makeIdentity(DOCTOR_B), PATIENT_LINKED, { candidateDrug: 'Aspirin' }),
    (err) => err instanceof ForbiddenException && err.getResponse().error === 'ACCOUNT_NOT_ACTIVATED',
  );

  // Unlinked patient -> 403
  await assert.rejects(
    () => ctrl.doctorDrugInteractions(makeIdentity(DOCTOR_A), PATIENT_UNLINKED, { candidateDrug: 'Aspirin' }),
    (err) => err instanceof ForbiddenException,
  );

  // Linked patient -> succeeds
  const res = await ctrl.doctorDrugInteractions(makeIdentity(DOCTOR_A), PATIENT_LINKED, { candidateDrug: 'Aspirin' });
  assert.ok(res && Array.isArray(res.warnings));
});

test('B3: createReviewRequest requires doctor or hospital; doctor cannot see/read/respond to unrelated or legacy null-company requests', async () => {
  const users = new Map([
    [DOCTOR_A, { id: DOCTOR_A, email: 'doca@hospital.test', displayName: 'Dr A', activatedAt: new Date(), disabledAt: null }],
    [PATIENT_LINKED, { id: PATIENT_LINKED, email: 'pat@example.com', displayName: 'Pat', activatedAt: new Date(), disabledAt: null }],
  ]);

  const reviews = [
    {
      id: REVIEW_LEGACY,
      patientId: 'prof-1',
      companyId: null,
      assignedDoctorId: null,
      documentId: 'doc-1',
      target: 'DOCTOR',
      title: 'Legacy unassigned',
      patientNotes: null,
      status: 'SUBMITTED',
      reviewerNote: null,
      reviewedByRole: null,
      reviewedAt: null,
      createdAt: new Date(),
      company: null,
      patient: { userId: PATIENT_LINKED, user: { id: PATIENT_LINKED, displayName: 'Pat', email: 'pat@example.com' } },
    },
    {
      id: REVIEW_DOC_B,
      patientId: 'prof-1',
      companyId: HOSPITAL_B,
      assignedDoctorId: DOCTOR_B,
      documentId: 'doc-2',
      target: 'DOCTOR',
      title: 'Assigned to B',
      patientNotes: null,
      status: 'SUBMITTED',
      reviewerNote: null,
      reviewedByRole: null,
      reviewedAt: null,
      createdAt: new Date(),
      company: { id: HOSPITAL_B, name: 'Hospital B' },
      patient: { userId: PATIENT_LINKED, user: { id: PATIENT_LINKED, displayName: 'Pat', email: 'pat@example.com' } },
    },
    {
      id: REVIEW_DOC_A,
      patientId: 'prof-1',
      companyId: HOSPITAL_A,
      assignedDoctorId: DOCTOR_A,
      documentId: null,
      target: 'DOCTOR',
      title: 'Assigned to A',
      patientNotes: null,
      status: 'SUBMITTED',
      reviewerNote: null,
      reviewedByRole: null,
      reviewedAt: null,
      createdAt: new Date(),
      company: { id: HOSPITAL_A, name: 'Hospital A' },
      patient: { userId: PATIENT_LINKED, user: { id: PATIENT_LINKED, displayName: 'Pat', email: 'pat@example.com' } },
    },
  ];

  const matchesWhere = (row, where) => {
    if (where.id && row.id !== where.id) return false;
    if (where.OR) {
      return where.OR.some((clause) => {
        if (clause.assignedDoctorId && row.assignedDoctorId !== clause.assignedDoctorId) return false;
        if (clause.target && row.target !== clause.target) return false;
        if (clause.assignedDoctorId === null && row.assignedDoctorId !== null) return false;
        if (clause.companyId === null && row.companyId !== null) return false;
        if (clause.companyId?.in && !clause.companyId.in.includes(row.companyId)) return false;
        return true;
      });
    }
    return true;
  };

  const db = {
    membership: { findMany: async () => [{ companyId: HOSPITAL_A }] },
    prescriptionReviewRequest: {
      findMany: async ({ where }) => reviews.filter((r) => matchesWhere(r, where)),
      findFirst: async ({ where }) => reviews.find((r) => matchesWhere(r, where)) ?? null,
      update: async ({ where, data }) => ({ id: where.id, ...data }),
    },
    $transaction: async (fn) => fn({
      prescriptionReviewRequest: {
        findFirst: async ({ where }) => reviews.find((r) => matchesWhere(r, where)) ?? null,
        update: async ({ where, data }) => ({ id: where.id, ...data }),
      },
      auditEvent: { create: async () => ({}) },
      notification: { create: async () => ({}) },
    }),
  };
  const patients = { scoped: async () => ({}) };
  const accounts = { current: async (id) => users.get(id.sub) };
  const ctrl = new V2FeaturesController(db, accounts, patients, {});
  ctrl.attachDocumentsToReviews = async (rows) => rows;

  // Missing doctorUserId and hospitalCompanyId -> 400
  await assert.rejects(
    () => ctrl.createReviewRequest(makeIdentity(PATIENT_LINKED), { target: 'DOCTOR', title: 'Test review' }),
    (err) => err instanceof BadRequestException,
  );

  // Doctor A sees ONLY REVIEW_DOC_A (not legacy null, not Doctor B) and masked email
  const list = await ctrl.doctorReviewRequests(makeIdentity(DOCTOR_A));
  assert.deepEqual(list.map((r) => r.id), [REVIEW_DOC_A]);
  assert.equal(list[0].patient.user.email, 'pa***@example.com');

  // Doctor A gets 404 on Doctor B's document and legacy document
  await assert.rejects(
    () => ctrl.doctorReviewDocument(makeIdentity(DOCTOR_A), REVIEW_DOC_B),
    (err) => err instanceof NotFoundException,
  );
  await assert.rejects(
    () => ctrl.doctorReviewDocument(makeIdentity(DOCTOR_A), REVIEW_LEGACY),
    (err) => err instanceof NotFoundException,
  );

  // Doctor A gets 404 responding to Doctor B's or legacy review request
  await assert.rejects(
    () => ctrl.doctorRespondReview(makeIdentity(DOCTOR_A), REVIEW_DOC_B, { status: 'VERIFIED', reviewerNote: 'ok' }),
    (err) => err instanceof NotFoundException,
  );
  await assert.rejects(
    () => ctrl.doctorRespondReview(makeIdentity(DOCTOR_A), REVIEW_LEGACY, { status: 'VERIFIED', reviewerNote: 'ok' }),
    (err) => err instanceof NotFoundException,
  );
});

test('B2: user search requires activation, blocks partial email outsiders, matches exact email or same company, and rate limits', async () => {
  const users = new Map([
    [GUEST_USER, { id: GUEST_USER, email: 'guest@example.com', activatedAt: null, disabledAt: null }],
    [PATIENT_LINKED, { id: PATIENT_LINKED, email: 'me@company.test', activatedAt: new Date(), disabledAt: null }],
  ]);
  const allUsers = [
    { id: 'colleague-1', displayName: 'Ali Colleague', email: 'ali@company.test', disabledAt: null, companyIds: [HOSPITAL_A] },
    { id: 'outsider-1', displayName: 'Sara Outsider', email: 'sara.secret@other.test', disabledAt: null, companyIds: [HOSPITAL_B] },
  ];

  const db = {
    membership: {
      findMany: async ({ where }) =>
        where.userId === PATIENT_LINKED ? [{ companyId: HOSPITAL_A }] : [],
    },
    user: {
      findMany: async ({ where }) =>
        allUsers
          .filter((u) => {
            if (u.id === where.id.not || u.disabledAt) return false;
            return where.OR.some((clause) => {
              if (clause.email?.equals) {
                return u.email.toLowerCase() === clause.email.equals.toLowerCase();
              }
              if (clause.AND) {
                const companyMatch = clause.AND[0].memberships.some.companyId.in.some((cid) => u.companyIds.includes(cid));
                const term = clause.AND[1].OR[0].displayName.contains.toLowerCase();
                return companyMatch && (u.displayName.toLowerCase().includes(term) || u.email.toLowerCase().includes(term));
              }
              return false;
            });
          })
          .map((u) => ({ id: u.id, displayName: u.displayName, email: u.email, memberships: [] })),
    },
  };

  const patientData = new PatientData(db, {});
  const accounts = { current: async (id) => users.get(id.sub) };
  const ctrl = new MedicalController(db, accounts, patientData, {});

  // Guest / unactivated -> 403 ACCOUNT_NOT_ACTIVATED
  await assert.rejects(
    () => ctrl.searchUsers(makeIdentity(GUEST_USER), { q: 'sara' }),
    (err) => err instanceof ForbiddenException && err.getResponse().error === 'ACCOUNT_NOT_ACTIVATED',
  );

  // Partial email of outsider -> empty
  const partialOutsider = await ctrl.searchUsers(makeIdentity(PATIENT_LINKED), { q: 'sara.sec' });
  assert.equal(partialOutsider.length, 0);

  // Exact full email of outsider -> matches with masked emailHint
  const exactOutsider = await ctrl.searchUsers(makeIdentity(PATIENT_LINKED), { q: 'sara.secret@other.test' });
  assert.equal(exactOutsider.length, 1);
  assert.equal(exactOutsider[0].emailHint, 'sa***@other.test');

  // Same-company partial name -> matches with masked emailHint
  const colleague = await ctrl.searchUsers(makeIdentity(PATIENT_LINKED), { q: 'ali' });
  assert.equal(colleague.length, 1);
  assert.equal(colleague[0].emailHint, 'al***@company.test');

  // Rate limit: 3 used above, 17 more allowed, 21st -> 429
  for (let i = 0; i < 17; i += 1) {
    await ctrl.searchUsers(makeIdentity(PATIENT_LINKED), { q: 'ali' });
  }
  await assert.rejects(
    () => ctrl.searchUsers(makeIdentity(PATIENT_LINKED), { q: 'ali' }),
    (err) => err instanceof HttpException && err.getStatus() === 429,
  );
});
