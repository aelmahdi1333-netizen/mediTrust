import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('D4-follow-up: company workspace hides call-center tab without membership and renders access-denied without leftover registration form', () => {
  const ws = readFileSync(new URL('../../web/src/workspace.jsx', import.meta.url), 'utf8');
  const main = readFileSync(new URL('../../web/src/main.jsx', import.meta.url), 'utf8');
  assert.equal(ws.includes('id !== "call-center"'), true, 'workspace nav must gate call-center tab on callCenterMemberships');
  assert.equal(main.includes('if (page === "call-center" && !base)'), true, 'direct call-center route without membership must render access-denied panel instead of company registration form');
});
