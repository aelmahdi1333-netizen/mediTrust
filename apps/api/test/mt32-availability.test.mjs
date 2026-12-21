import test from 'node:test';import assert from 'node:assert/strict';import {bookingFixture} from './booking-fixture.mjs';
test('MT32: available slots are authenticated, grouped, bounded, and cannot overlap',async t=>{
 const f=await bookingFixture(t),body=f.slotBody(),date=body.startsAt.slice(0,10),from=new Date(Date.parse(date)-86400000).toISOString().slice(0,10),to=new Date(Date.parse(date)+86400000).toISOString().slice(0,10),url='/me/doctors/'+f.doctor.id+'/availability?from='+from+'&to='+to;
 await f.api('GET',url,null,401);assert.deepEqual(await f.api('GET',url,f.alice,200),{days:[]});
 await f.api('POST','/operations/directory/slots',f.alice,403,body);
 const id=await f.slot();
 const rows=(await f.api('GET',url,f.alice,200)).days.flatMap(d=>d.slots);
 assert.deepEqual(rows,[{slotId:id,startsAt:body.startsAt,endsAt:body.endsAt}]);
 await f.api('POST','/operations/directory/slots',f.operator,409,f.slotBody(5,30));
 await f.api('GET','/me/doctors/'+f.doctor.id+'/availability?from=2026-02-30&to=2026-03-01',f.alice,400);
});
