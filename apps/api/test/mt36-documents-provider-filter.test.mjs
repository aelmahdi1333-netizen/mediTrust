import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID,createHash} from 'node:crypto';import {bookingFixture} from './booking-fixture.mjs';
test('MT36: additive provider/dependent filters preserve document array and ownership',async t=>{
 const f=await bookingFixture(t);
 assert.deepEqual(await f.api('GET','/me/documents',f.alice,200),[]);
 const save=async(patientId,providerId,dependentId)=>{const digest=createHash('sha256').update(randomUUID()).digest('hex');return f.owner.document.create({data:{patientId,providerId,dependentId,kind:'LAB_REPORT',objectKey:patientId+'/LAB_REPORT/'+digest+'.jpg',sha256:digest}});};
 const one=await save(f.alice.patientId,f.provider.id,f.dependent.id),two=await save(f.alice.patientId,null,null);await save(f.bob.patientId,f.provider.id,f.otherDependent.id);
 const old=await f.owner.document.findMany({where:{patientId:f.alice.patientId},select:{id:true,kind:true,status:true,mimeType:true,createdAt:true,version:true,draft:true,provider:true,requestedProvider:true},orderBy:[{createdAt:'desc'},{id:'desc'}],take:50});
 const full=await f.api('GET','/me/documents',f.alice,200);
 assert.equal(JSON.stringify(full),JSON.stringify(old));assert.deepEqual(new Set(full.map(d=>d.id)),new Set([one.id,two.id]));
 assert.deepEqual((await f.api('GET','/me/documents?providerId='+f.provider.id,f.alice,200)).map(d=>d.id),[one.id]);
 assert.deepEqual((await f.api('GET','/me/documents?dependentId='+f.dependent.id,f.alice,200)).map(d=>d.id),[one.id]);
 await f.api('GET','/me/documents?dependentId='+f.otherDependent.id,f.alice,403);
 await f.api('GET','/me/documents?dependentId=not-a-uuid',f.alice,400);
 await assert.rejects(()=>save(f.alice.patientId,f.provider.id,f.otherDependent.id));
});
