import test from 'node:test';
import assert from 'node:assert/strict';
import { PortalController } from '../../../dist/app.js';

const identity = { subject: 'test-subject', email: 'test@example.test', emailVerified: true, name: null, mfa: false, issuedAt: 1 };

test('explicit registration rejects an unverified email before any database access', async () => {
  const controller = new PortalController({ $transaction: () => assert.fail('database access') }, {}, {});
  await assert.rejects(() => controller.register({ ...identity, emailVerified: false }), { status: 401 });
});
test('a concurrent pending account claim cannot return another identity account', async () => {
  const pending = { id: 'test-id', subject: 'pending:test', email: identity.email };
  const controller = new PortalController({
    $transaction: fn => fn({
      user: {
        findUnique: async ({where}) => where.email ? pending : null,
        updateMany: async () => ({count: 0}),
        findUniqueOrThrow: async () => assert.fail('must not return account claimed by another identity'),
      }
    })
  }, {}, {});
  await assert.rejects(() => controller.register(identity), { status: 409 });
});

test('sensitive operations reject stale MFA and invalid configuration cannot disable expiry', async () => {
  const { requireMfa } = await import('../../../dist/auth.js');
  const previous = process.env.MFA_RECENT_SECONDS;
  try {
    const now = Math.floor(Date.now() / 1000);
    const fresh = {...identity, mfa: true, authTime: now};
    const stale = {...fresh, authTime: now-400};
    delete process.env.MFA_RECENT_SECONDS;
    assert.doesNotThrow(() => requireMfa(fresh, true));
    assert.throws(() => requireMfa(stale, true), {status:403});
    process.env.MFA_RECENT_SECONDS='not-a-number';
    assert.throws(() => requireMfa(stale, true), {status:403});
  } finally {
    if (previous === undefined) delete process.env.MFA_RECENT_SECONDS;
    else process.env.MFA_RECENT_SECONDS=previous;
  }
});
