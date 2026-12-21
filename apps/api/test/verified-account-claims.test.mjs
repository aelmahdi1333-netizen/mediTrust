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
