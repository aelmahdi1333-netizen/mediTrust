import test from 'node:test';
import assert from 'node:assert/strict';
import { limitPerAddress } from '../../../dist/http.js';

test('MT-07: emergency lookup limiter allows 45 requests per minute and rejects the 46th with 429', () => {
  const middleware = limitPerAddress(45, 'emergency_lookup');
  let passed = 0;
  let status429 = 0;
  let retryAfter = null;

  for (let i = 0; i < 46; i += 1) {
    const res = {
      setHeader: (k, v) => { if (k === 'Retry-After') retryAfter = v; },
      status: (code) => ({
        json: () => { if (code === 429) status429 += 1; },
      }),
    };
    middleware({ ip: '203.0.113.10' }, res, () => { passed += 1; });
  }

  assert.equal(passed, 45);
  assert.equal(status429, 1);
  assert.ok(Number(retryAfter) > 0);
});
