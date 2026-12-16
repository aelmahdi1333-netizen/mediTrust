import test from 'node:test';
import assert from 'node:assert/strict';
import { assertPasswordFlowIdentity } from '../../../dist/web-auth.js';

function fakeJwt(payload) {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.sig`;
}

test('MT-10: assertPasswordFlowIdentity rejects Google or other social identity_provider claims', () => {
  assert.throws(
    () => assertPasswordFlowIdentity(fakeJwt({ sub: 'u1', identity_provider: 'google' })),
    /Social identity providers are disabled/,
  );
  assert.throws(
    () => assertPasswordFlowIdentity(fakeJwt({ sub: 'u1' }), fakeJwt({ sub: 'u1', idp: 'google' })),
    /Social identity providers are disabled/,
  );
  assert.doesNotThrow(() => assertPasswordFlowIdentity(fakeJwt({ sub: 'u1' })));
  assert.doesNotThrow(() => assertPasswordFlowIdentity(fakeJwt({ sub: 'u1', identity_provider: 'password' })));
});
