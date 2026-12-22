import test from 'node:test';import assert from 'node:assert/strict';import {bookingFixture} from './booking-fixture.mjs';
test('MT32: available slots are authenticated, grouped, bounded, and cannot overlap',async t=>{
 const f=await bookingFixture(t),body=f.slotBody(),date=body.startsAt.slice(0,10),from=new Date(Date.parse(date)-86400000).toISOString().slice(0,10),to=new Date(Date.parse(date)+86400000).toISOString().slice(0,10),url='/me/doctors/'+f.doctor.id+'/availability?providerId='+f.provider.id+'&from='+from+'&to='+to;
 await f.api('GET',url,null,401);assert.deepEqual(await f.api('GET',url,f.alice,200),{days:[]});
 await f.api('POST','/operations/directory/slots',f.alice,403,body);
 const id=await f.slot();
 const rows=(await f.api('GET',url,f.alice,200)).days.flatMap(d=>d.slots);
 assert.deepEqual(rows.map(s=>({...s,startsAt:new Date(s.startsAt).toISOString(),endsAt:new Date(s.endsAt).toISOString()})),[{slotId:id,providerId:f.provider.id,startsAt:body.startsAt,endsAt:body.endsAt}]);
 const other=await f.secondFacility(),otherBody={...f.slotBody(90),providerId:other.id};
 const otherId=(await f.api('POST','/operations/directory/slots',f.operator,201,otherBody)).id;
 const all=(await f.api('GET',url,f.alice,200)).days.flatMap(d=>d.slots);
 assert.deepEqual(all.map(({slotId,providerId})=>({slotId,providerId})),[{slotId:id,providerId:f.provider.id}]);
 const otherRows=(await f.api('GET',url.replace(f.provider.id,other.id),f.alice,200)).days.flatMap(d=>d.slots);
 assert.deepEqual(otherRows.map(({slotId,providerId})=>({slotId,providerId})),[{slotId:otherId,providerId:other.id}]);
 await f.api('POST','/operations/directory/slots',f.operator,409,{...f.slotBody(5,30),providerId:other.id});
 await f.api('POST','/operations/directory/slots',f.operator,409,f.slotBody(5,30));
 await f.api('GET','/me/doctors/'+f.doctor.id+'/availability?providerId='+f.provider.id+'&from=2026-02-30&to=2026-03-01',f.alice,400);
});
