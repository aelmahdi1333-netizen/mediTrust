import test from 'node:test';
import assert from 'node:assert/strict';
import {clinicDays, dayInZone, slotGroup, holdBody, confirmBody} from '../src/booking-helpers.js';

test('clinic calendar observes branch timezone and actual weekdays',()=>{
  assert.equal(dayInZone('2026-12-20T22:15:00Z','Africa/Cairo'),'2026-12-21');
  assert.deepEqual(clinicDays('2026-12-21',[{weekday:1}]),['2026-12-21','2026-12-28','2027-01-04','2027-01-11','2027-01-18']);
  assert.equal(slotGroup('2026-12-21T05:00:00Z','Africa/Cairo'),0);
  assert.equal(slotGroup('2026-12-21T12:00:00Z','Africa/Cairo'),1);
  assert.equal(slotGroup('2026-12-21T16:00:00Z','Africa/Cairo'),2);
});
test('booking identifiers and fees cannot be overridden by form values',()=>{
  assert.deepEqual(holdBody({id:'test-slot',fee:1}),{slotId:'test-slot'});
  const fields = [['visitType','FIRST_VISIT'],['patientId','untrusted'],['doctorId','untrusted'],['holdId','untrusted'],['fee','0'],['contactEmail',''],['sponsorId','']];
  assert.deepEqual(confirmBody(fields,{id:'test-hold'}),{visitType:'FIRST_VISIT',holdId:'test-hold'});
});
