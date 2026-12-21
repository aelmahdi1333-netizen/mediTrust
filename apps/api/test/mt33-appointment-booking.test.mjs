import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';import {bookingFixture} from './booking-fixture.mjs';
test('MT33: concurrent slot booking has one winner; idempotency and dependent ownership enforced',async t=>{
 const f=await bookingFixture(t),slotId=await f.slot(),body={doctorUserId:f.doctor.id,slotId};
 assert.deepEqual(await f.api('GET','/me/appointments',f.alice,200),{items:[],nextCursor:null});
 await f.api('POST','/me/appointments',f.guest,403,body,randomUUID());
 const denied=await f.api('POST','/me/appointments',f.alice,403,{...body,dependentId:f.otherDependent.id},randomUUID());assert.equal(denied.message,'DEPENDENT_NOT_OWNED');
 const [k1,k2]=[randomUUID(),randomUUID()];
 const [a,b]=await Promise.all([f.request('POST','/me/appointments',f.alice,{...body,dependentId:f.dependent.id},k1),f.request('POST','/me/appointments',f.bob,body,k2)]);
 assert.deepEqual([a.status,b.status].sort(),[201,409]);assert.equal((a.status===409?a:b).json.message,'SLOT_UNAVAILABLE');
 const winner=a.status===201?{who:f.alice,key:k1,input:{...body,dependentId:f.dependent.id},res:a}:{who:f.bob,key:k2,input:body,res:b};
 assert.equal(await f.owner.appointment.count({where:{slotId,status:'CONFIRMED'}}),1);
 const replay=await f.api('POST','/me/appointments',winner.who,201,winner.input,winner.key);assert.equal(replay.appointment.id,winner.res.json.appointment.id);
 const reused=await f.api('POST','/me/appointments',winner.who,409,{...winner.input,reason:'TEST change'},winner.key);assert.equal(reused.message,'IDEMPOTENCY_KEY_REUSED');
 const loser=winner.who===f.alice?f.bob:f.alice;
 assert.deepEqual(await f.api('GET','/me/appointments',loser,200),{items:[],nextCursor:null});
 if(winner.who===f.alice)assert.equal(replay.appointment.dependentId,f.dependent.id);
});
