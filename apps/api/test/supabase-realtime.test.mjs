import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exportJWK, generateKeyPair, jwtVerify } from 'jose';
import { broadcastNotification, realtimeSession, supabaseUrl } from '../../../dist/supabase-realtime.js';
import { RealtimeNotificationWorker } from '../../../dist/realtime-notification-worker.js';

const recipient = '00000000-0000-4000-8000-000000000001';
const event = '00000000-0000-4000-8000-000000000002';
const url = 'https://synthetic-project.supabase.co';

test('unconfigured Realtime leaves the authenticated inbox available', async () => {
  assert.deepEqual(await realtimeSession(recipient, {}), { enabled: false });
});

test('private Realtime token contains only the authenticated recipient and receive scope', async () => {
  const { publicKey, privateKey } = await generateKeyPair('ES256', { extractable: true });
  const jwk = { ...await exportJWK(privateKey), kid: 'synthetic-test' };
  const session = await realtimeSession(recipient, { SUPABASE_URL: url,
    SUPABASE_PUBLISHABLE_KEY: 'synthetic-publishable-key', SUPABASE_REALTIME_SIGNING_JWK: JSON.stringify(jwk) });
  assert.equal(session.topic, `notifications:${recipient}`);
  assert.equal(session.expiresIn, 240);
  const { payload } = await jwtVerify(session.token, publicKey, { audience: 'authenticated', algorithms: ['ES256'] });
  assert.equal(payload.sub, recipient);
  assert.equal(payload.role, 'authenticated');
  assert.equal(payload.notification_scope, 'receive');
  assert.equal(payload.exp - payload.iat, 240);
  assert.ok(!JSON.stringify(session).includes(jwk.d));
  assert.throws(() => supabaseUrl('http://synthetic-project.supabase.co'), /Invalid Supabase/);
  assert.throws(() => supabaseUrl('https://supabase.co.attacker.invalid'), /Invalid Supabase/);
});

test('broadcast sends a private wake-up with no medical data or notification category', async () => {
  await broadcastNotification(recipient, { SUPABASE_URL: url, SUPABASE_SECRET_KEY: 'synthetic-secret' }, async (target, init) => {
    assert.equal(target.href, `${url}/realtime/v1/api/broadcast/${encodeURIComponent('notifications:'+recipient)}/events/refresh?private=true`);
    assert.equal(init.redirect, 'error');
    assert.equal(init.headers.apikey, 'synthetic-secret');
    assert.deepEqual(JSON.parse(init.body), {});
    return new Response(null, { status: 202 });
  });
  await assert.rejects(() => broadcastNotification(recipient, { SUPABASE_URL: url, SUPABASE_SECRET_KEY: 'synthetic-secret' },
    async () => new Response('provider details', { status: 503 })), /Realtime broadcast failed/);
});

function harness(row, send) {
  const updates = [];
  const db = { $transaction: async (run) => run({ $queryRaw: async () => row ? [row] : [],
    realtimeNotificationOutbox: { update: async (value) => updates.push(value) } }) };
  return { updates, worker: new RealtimeNotificationWorker(db, send) };
}

test('outbox marks only acknowledged broadcasts as dispatched', async () => {
  const row = { notificationId: event, userId: recipient, attempts: 0 };
  const successful = harness(row, async (id) => assert.equal(id, recipient));
  assert.equal(await successful.worker.tick(), true);
  assert.equal(successful.updates[0].where.notificationId, event);
  const failed = harness(row, async () => { throw new Error('simulated failure'); });
  assert.equal(await failed.worker.tick(), true);
  assert.equal(failed.updates[0].data.dispatchedAt, undefined);
  assert.equal(failed.updates[0].data.attempts, 1);
  assert.ok(failed.updates[0].data.nextAttemptAt.getTime() > Date.now());
  const exhausted = harness({ ...row, attempts: 7 }, async () => { throw new Error('simulated failure'); });
  await exhausted.worker.tick();
  assert.equal(exhausted.updates[0].data.attempts, 8);
  assert.ok(exhausted.updates[0].data.failedAt instanceof Date);
});

test('empty queue is idle', async () => {
  const never = async () => assert.fail('unexpected broadcast');
  assert.equal(await harness(null, never).worker.tick(), false);
});
