import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  resolveDeepLink,
  formatBookingReference,
  resolveRescheduleDay,
} from '../src/deep-link.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webSrc = path.resolve(__dirname, '../src');

test('deep-link: /individual routes to individual workspace overview', () => {
  const res = resolveDeepLink('/individual', '');
  assert.equal(res.workspace, 'individual');
  assert.equal(res.page, 'overview');
  assert.equal(res.slideIndex, 0);
  assert.equal(res.isDeepLink, true);
  assert.equal(res.loginHref, '/v1/auth/login?mode=individual');
});

test('deep-link: /organizations routes to company workspace', () => {
  const res = resolveDeepLink('/organizations', '');
  assert.equal(res.workspace, 'company');
  assert.equal(res.page, 'overview');
  assert.equal(res.slideIndex, 2);
  assert.equal(res.isDeepLink, true);
  assert.equal(res.loginHref, '/v1/auth/login?mode=company');
});

test('deep-link: /emergency-card routes to individual emergency page', () => {
  const res = resolveDeepLink('/emergency-card', '');
  assert.equal(res.workspace, 'individual');
  assert.equal(res.page, 'emergency');
  assert.equal(res.slideIndex, 1);
  assert.equal(res.isDeepLink, true);
  assert.equal(res.loginHref, '/v1/auth/login?mode=individual&page=emergency');
});

test('deep-link: query parameters override pathname defaults', () => {
  const res = resolveDeepLink('/individual', '?workspace=operations&page=account');
  assert.equal(res.workspace, 'operations');
  assert.equal(res.page, 'account');
});

test('reschedule day defaults to current appointment scheduledFor Cairo date when available', () => {
  const appt = { scheduledFor: '2026-12-28T10:00:00+02:00' };
  const days = [
    { date: '2026-12-26', slots: [] },
    { date: '2026-12-27', slots: [] },
    { date: '2026-12-28', slots: [] },
  ];
  assert.equal(resolveRescheduleDay(appt, days), '2026-12-28');
  assert.equal(resolveRescheduleDay({ scheduledFor: '2027-01-15T10:00:00+02:00' }, days), '2026-12-26');
});

test('booking reference formats deterministically from appointment id', () => {
  assert.equal(formatBookingReference('550e8400-e29b-41d4-a716-446655440000'), 'MT-550E8400');
  assert.equal(formatBookingReference(''), '');
});

test('stale directory filter separation and sidebar non-clipping guards are in place', () => {
  const mainSrc = fs.readFileSync(path.join(webSrc, 'main.jsx'), 'utf8');
  const careCompSrc = fs.readFileSync(path.join(webSrc, 'care-components.jsx'), 'utf8');
  const carePagesSrc = fs.readFileSync(path.join(webSrc, 'care-pages.jsx'), 'utf8');
  const wsCss = fs.readFileSync(path.join(webSrc, 'workspace.css'), 'utf8');

  assert.match(mainSrc, /careDoctorContext/, 'opening a doctor must use careDoctorContext instead of mutating directory filters');
  assert.match(mainSrc, /clearDirectoryFilters/, 'navigate must support clearDirectoryFilters');
  assert.match(carePagesSrc, /clearDirectoryFilters:\s*true/, 'AppointmentsPage Book button must clear stale directory filters');
  assert.match(carePagesSrc, /resolveRescheduleDay\(appt,\s*list\)/, 'reschedule must resolve day from scheduledFor');
  assert.match(careCompSrc, /formatBookingReference\(appointment\.id\)/, 'MtAppointmentCard must render booking reference');
  assert.match(wsCss, /\.portal-nav button\s*\{[\s\S]*white-space:\s*normal/, 'sidebar nav buttons must wrap cleanly without clipping');
});
