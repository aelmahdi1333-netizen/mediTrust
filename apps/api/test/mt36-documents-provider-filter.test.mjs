import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID,createHash} from 'node:crypto';import {bookingFixture} from './booking-fixture.mjs';
test('MT36: additive provider/dependent filters preserve document array and ownership',async t=>{
 const f=await bookingFixture(t);
 assert.deepEqual(await f.api('GET','/me/documents',f.alice,200),[]);
 const save=async(patientId,providerId,dependentId)=>{const digest=createHash('sha256').update(randomUUID()).digest('hex');return f.owner.document.create({data:{patientId,providerId,dependentId,kind:'LAB_REPORT',objectKey:patientId+'/LAB_REPORT/'+digest+'.jpg',sha256:digest}});};
 const one=await save(f.alice.patientId,f.provider.id,f.dependent.id),two=await save(f.alice.patientId,null,null);await save(f.bob.patientId,f.provider.id,f.otherDependent.id);
 const old=await f.owner.document.findMany({where:{patientId:f.alice.patientId},select:{id:true,kind:true,status:true,mimeType:true,createdAt:true,version:true,draft:true,provider:true,requestedProvider:true,dependentId:true},orderBy:[{createdAt:'desc'},{id:'desc'}],take:50});
 const full=await f.api('GET','/me/documents',f.alice,200);
 assert.equal(JSON.stringify(full),JSON.stringify(old));assert.equal(full.find(d=>d.id===one.id).dependentId,f.dependent.id);assert.equal(full.find(d=>d.id===two.id).dependentId,null);assert.deepEqual(new Set(full.map(d=>d.id)),new Set([one.id,two.id]));
 assert.deepEqual((await f.api('GET','/me/documents?providerId='+f.provider.id,f.alice,200)).map(d=>d.id),[one.id]);
 assert.deepEqual((await f.api('GET','/me/documents?dependentId='+f.dependent.id,f.alice,200)).map(d=>d.id),[one.id]);
 await f.api('GET','/me/documents?dependentId='+f.otherDependent.id,f.alice,403);
 await f.api('GET','/me/documents?dependentId=not-a-uuid',f.alice,400);
 await assert.rejects(()=>save(f.alice.patientId,f.provider.id,f.otherDependent.id));
});

test('MT36 addendum 2: document upload targets an owned dependent or self without changing the response',async t=>{
 const f=await bookingFixture(t);
 const pdf=Buffer.from('%PDF-1.4\n%TEST '+randomUUID()+'\n%%EOF\n'),selfPdf=Buffer.from('%PDF-1.4\n%TEST '+randomUUID()+'\n%%EOF\n');
 async function upload(bytes,dependentId,expected,who=f.alice){
  const res=await fetch(f.base+'/me/documents?kind=LAB_REPORT&provider=manual'+(dependentId?'&dependentId='+dependentId:''),{method:'POST',headers:{Authorization:'Bearer '+who.token,'Content-Type':'application/pdf'},body:bytes});
  const json=await res.json();assert.equal(res.status,expected,JSON.stringify(json));return json;
 }
 await upload(pdf,f.otherDependent.id,404);
 await upload(pdf,randomUUID(),404);
 await upload(pdf,'not-a-uuid',400);
 assert.equal(await f.owner.document.count({where:{patientId:f.alice.patientId}}),0);
 const child=await upload(pdf,f.dependent.id,201);
 assert.equal((await f.owner.document.findUniqueOrThrow({where:{id:child.id}})).dependentId,f.dependent.id);
 assert.equal(Object.hasOwn(child,'dependentId'),false);
 assert.equal((await upload(pdf,f.dependent.id,201)).id,child.id);
 await upload(pdf,undefined,409);
 const self=await upload(selfPdf,undefined,201);
 assert.equal((await f.owner.document.findUniqueOrThrow({where:{id:self.id}})).dependentId,null);
 assert.deepEqual(Object.keys(self).sort(),Object.keys(child).sort());
 assert.deepEqual((await f.api('GET','/me/documents?dependentId='+f.dependent.id,f.alice,200)).map(d=>d.id),[child.id]);
 await upload(selfPdf,f.dependent.id,409);
 assert.equal(await f.owner.document.count({where:{patientId:f.alice.patientId}}),2);
 assert.deepEqual(await f.api('GET','/me/documents',f.bob,200),[]);
});
