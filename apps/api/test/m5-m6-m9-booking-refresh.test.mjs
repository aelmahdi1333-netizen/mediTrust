import test from 'node:test';
import assert from 'node:assert/strict';
import { createCareApi } from '../../web/src/care-api.js';

test('M9: createAppointment refreshes expired session once and retries with the exact same Idempotency-Key', async () => {
  const calls = [];
  const originalFetch = globalThis.fetch;
  let bookingAttempt = 0;

  globalThis.fetch = async (url, init) => {
    calls.push({ url, headers: init?.headers, method: init?.method });
    if (url === '/v1/me/appointments') {
      bookingAttempt += 1;
      if (bookingAttempt === 1) {
        return new Response(JSON.stringify({ statusCode: 401, message: 'Unauthorized' }), { status: 401 });
      }
      return new Response(JSON.stringify({ appointment: { id: 'apt-1' } }), { status: 201 });
    }
    if (url === '/v1/auth/refresh') {
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  try {
    const care = createCareApi(() => { throw new Error('unused'); });
    const res = await care.createAppointment(
      { doctorUserId: 'd-1', providerId: 'p-1', specialtyId: 's-1', slotId: 'slot-1' },
      'idem-key-123',
    );
    assert.equal(res.appointment.id, 'apt-1');
    assert.equal(calls.length, 3);
    assert.equal(calls[0].url, '/v1/me/appointments');
    assert.equal(calls[0].headers['Idempotency-Key'], 'idem-key-123');
    assert.equal(calls[1].url, '/v1/auth/refresh');
    assert.equal(calls[1].headers['X-Portal-Request'], '1');
    assert.equal(calls[2].url, '/v1/me/appointments');
    assert.equal(calls[2].headers['Idempotency-Key'], 'idem-key-123');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('M9: createAppointment returns clear Arabic SESSION_EXPIRED error when refresh also fails', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (url === '/v1/me/appointments') {
      return new Response(JSON.stringify({ statusCode: 401, message: 'Unauthorized' }), { status: 401 });
    }
    if (url === '/v1/auth/refresh') {
      return new Response(JSON.stringify({ statusCode: 401, message: 'Refresh expired' }), { status: 401 });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  try {
    const care = createCareApi(() => { throw new Error('unused'); });
    await assert.rejects(
      () => care.createAppointment({ doctorUserId: 'd-1', providerId: 'p-1', slotId: 'slot-1' }, 'idem-key-456'),
      (err) => err.status === 401 && err.code === 'SESSION_EXPIRED' && err.message.includes('انتهت جلستك'),
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
