import test from 'node:test';
import assert from 'node:assert/strict';
import { Accounts } from '../../../dist/auth.js';

function makeConcurrentDb() {
  const usersBySubject = new Map();
  const usersByEmail = new Map();
  const profiles = new Map();
  let createAttempts = 0;

  const db = {
    user: {
      findUnique: async ({ where }) => {
        if (where.subject) return usersBySubject.get(where.subject) ?? null;
        if (where.email) return usersByEmail.get(where.email) ?? null;
        return null;
      },
      findUniqueOrThrow: async ({ where }) => {
        const u = where.id ? [...usersBySubject.values()].find((x) => x.id === where.id) : null;
        if (!u) throw new Error('NotFound');
        return u;
      },
      create: async ({ data }) => {
        createAttempts += 1;
        // Yield once so all 5 concurrent callers enter the race simultaneously
        await new Promise((r) => setTimeout(r, 15));
        if (usersBySubject.has(data.subject) || usersByEmail.has(data.email)) {
          const err = new Error('Unique constraint failed');
          err.code = 'P2002';
          throw err;
        }
        const created = {
          id: 'u-new-1',
          subject: data.subject,
          email: data.email,
          displayName: data.displayName ?? null,
          platformRole: 'USER',
          activatedAt: null,
          disabledAt: null,
          sessionsValidAfter: null,
        };
        usersBySubject.set(created.subject, created);
        usersByEmail.set(created.email, created);
        return created;
      },
      updateMany: async ({ where, data }) => {
        const existing = usersByEmail.get(where.email);
        if (!existing || existing.subject !== where.subject) return { count: 0 };
        usersBySubject.delete(existing.subject);
        Object.assign(existing, data);
        usersBySubject.set(existing.subject, existing);
        return { count: 1 };
      },
      findMany: async () => [],
    },
    patientProfile: {
      createMany: async ({ data }) => {
        for (const row of data) {
          if (!profiles.has(row.userId)) profiles.set(row.userId, { userId: row.userId });
        }
        return { count: data.length };
      },
    },
    auditEvent: {
      create: async () => ({ id: 'audit-1' }),
    },
    notification: {
      create: async () => ({ id: 'notif-1' }),
    },
    $transaction: async (fn) => fn(db),
  };

  return { db, usersBySubject, profiles, getCreateAttempts: () => createAttempts };
}

test('M1: 5 concurrent first-time sign-ins return the same single User & PatientProfile with zero 500s', async () => {
  const { db, usersBySubject, profiles, getCreateAttempts } = makeConcurrentDb();
  const accounts = new Accounts(db);
  const identity = {
    subject: 'oidc:brand-new-user',
    email: 'new.user@example.com',
    name: 'Test New User',
    emailVerified: true,
    mfa: false,
    issuedAt: Math.floor(Date.now() / 1000),
  };

  const results = await Promise.all(
    Array.from({ length: 5 }, () => accounts.current(identity)),
  );

  assert.equal(results.length, 5);
  assert.ok(getCreateAttempts() >= 2, 'Expected concurrent calls to race into create()');
  for (const r of results) {
    assert.equal(r.id, 'u-new-1');
    assert.equal(r.email, 'new.user@example.com');
  }
  assert.equal(usersBySubject.size, 1);
  assert.equal(profiles.size, 1);
});

test('M1: concurrent claim of a pending account succeeds for both callers without 403/500', async () => {
  const { db, usersBySubject, profiles } = makeConcurrentDb();
  const pendingUser = {
    id: 'u-pending-1',
    subject: 'pending:abc',
    email: 'pending@example.com',
    displayName: 'Pending User',
    platformRole: 'USER',
    activatedAt: null,
    disabledAt: null,
    sessionsValidAfter: null,
  };
  usersBySubject.set(pendingUser.subject, pendingUser);
  db.user.findUnique = async ({ where }) => {
    if (where.subject) return usersBySubject.get(where.subject) ?? null;
    if (where.email) return [...usersBySubject.values()].find((u) => u.email === where.email) ?? null;
    return null;
  };
  db.user.updateMany = async ({ where, data }) => {
    await new Promise((r) => setTimeout(r, 10));
    const existing = [...usersBySubject.values()].find((u) => u.id === where.id);
    if (!existing || existing.subject !== where.subject) return { count: 0 };
    usersBySubject.delete(existing.subject);
    Object.assign(existing, data);
    usersBySubject.set(existing.subject, existing);
    return { count: 1 };
  };

  const accounts = new Accounts(db);
  const identity = {
    subject: 'oidc:claimed-1',
    email: 'pending@example.com',
    name: 'Pending User',
    emailVerified: true,
    mfa: false,
    issuedAt: Math.floor(Date.now() / 1000),
  };

  const [a, b] = await Promise.all([accounts.current(identity), accounts.current(identity)]);
  assert.equal(a.id, 'u-pending-1');
  assert.equal(b.id, 'u-pending-1');
  assert.equal(a.subject, 'oidc:claimed-1');
  assert.equal(b.subject, 'oidc:claimed-1');
  assert.equal(profiles.size, 1);
});
