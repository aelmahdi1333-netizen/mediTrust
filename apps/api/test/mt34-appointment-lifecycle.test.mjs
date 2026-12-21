import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';import {bookingFixture} from './booking-fixture.mjs';
test('MT34: cancellation, reschedule, cutoff and owner isolation',async t=>{
 const f=await bookingFixture(t),first=await f.slot(),second=await f.slot(120);
 const a=(await f.api('POST','/me/appointments',f.alice,201,{doctorUserId:f.doctor.id,slotId:first},randomUUID())).appointment;
 await f.api('POST','/me/appointments/'+a.id+'/cancel',f.bob,404,{});
 const moved=(await f.api('POST','/me/appointments/'+a.id+'/reschedule',f.alice,200,{slotId:second})).appointment;
 assert.equal(moved.id,a.id);assert.equal((await f.owner.availabilitySlot.findUnique({where:{id:first}})).status,'OPEN');
 const cancelled=(await f.api('POST','/me/appointments/'+a.id+'/cancel',f.alice,200,{reason:'TEST reason'})).appointment;
 assert.equal(cancelled.status,'CANCELLED_BY_PATIENT');assert.equal((await f.owner.availabilitySlot.findUnique({where:{id:second}})).status,'OPEN');
 assert.deepEqual(await f.api('GET','/me/appointments',f.alice,200),{items:[],nextCursor:null});
 await f.api('POST','/me/appointments/'+a.id+'/cancel',f.alice,409,{});
 const start=new Date(Date.now()+90*60000),end=new Date(start.getTime()+30*60000);
 const near=(await f.api('POST','/operations/directory/slots',f.operator,201,{doctorUserId:f.doctor.id,providerId:f.provider.id,startsAt:start.toISOString(),endsAt:end.toISOString()})).id;
 const b=(await f.api('POST','/me/appointments',f.alice,201,{doctorUserId:f.doctor.id,slotId:near},randomUUID())).appointment;
 const conflict=await f.api('POST','/me/appointments/'+b.id+'/cancel',f.alice,409,{});assert.match(conflict.message,/APPOINTMENT_NOT_CANCELLABLE.*120/);
});
