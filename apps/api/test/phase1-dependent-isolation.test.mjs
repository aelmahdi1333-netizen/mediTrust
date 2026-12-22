import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {bookingFixture} from './booking-fixture.mjs';
import {PatientData} from '../../../dist/patient-data.js';

async function doc(f,dependentId,title,status='REVIEW'){
 const sha256=createHash('sha256').update(randomUUID()).digest('hex');
 return f.owner.document.create({data:{patientId:f.alice.patientId,dependentId,kind:'PRESCRIPTION',status,
  objectKey:f.alice.patientId+'/PRESCRIPTION/'+sha256+'.jpg',sha256,draft:{items:[{kind:'MEDICATION',title,details:{dose:'TEST'}}]}}});
}
async function entry(f,dependentId,title,documentId=null){
 return f.owner.medicalEntry.create({data:{patientId:f.alice.patientId,dependentId,kind:'MEDICATION',title,details:{},documentId,reviewedBy:f.alice.id}});
}
test('Phase 1.1: patient approval preserves dependent identity and excludes it from holder timeline',async t=>{
 const f=await bookingFixture(t),d=await doc(f,f.dependent.id,'TEST dependent');
 await f.api('POST','/me/extractions/'+d.id+'/approve',f.alice,201,{version:d.version,rows:[{kind:'MEDICATION',title:'TEST dependent',details:{dose:'TEST'}}]});
 const e=await f.owner.medicalEntry.findFirstOrThrow({where:{documentId:d.id}});assert.equal(e.dependentId,f.dependent.id);
 const holder=await entry(f,null,'TEST holder');
 const result=await f.api('GET','/me/medical-entries',f.alice,200);
 assert.ok(result.items.some(x=>x.id===holder.id));assert.ok(!result.items.some(x=>x.id===e.id));
 const search=await f.api('GET','/me/medical-entries?q=TEST%20dependent',f.alice,200);assert.deepEqual(search.items,[]);
});
test('Phase 1.2: holder clinic QR excludes dependent entries',async t=>{
 const f=await bookingFixture(t),h=await entry(f,null,'TEST holder QR'),d=await entry(f,f.dependent.id,'TEST dependent QR');
 const qr=await f.api('POST','/me/clinic-qr',f.alice,201,{});
 const opened=await f.api('POST','/doctor/clinic-qr/open',f.doctor,201,{token:qr.qrPayload});
 assert.ok(opened.summary.medications.some(x=>x.id===h.id));assert.ok(!opened.summary.medications.some(x=>x.id===d.id));
});
test('Phase 1.3: AI context defaults to holder and explicit dependent/document selects only that subject',async t=>{
 const f=await bookingFixture(t),h=await doc(f,null,'TEST_HOLDER_DOC'),d=await doc(f,f.dependent.id,'TEST_DEPENDENT_DOC');
 await entry(f,null,'TEST_HOLDER_ENTRY',h.id);await entry(f,f.dependent.id,'TEST_DEPENDENT_ENTRY',d.id);
 const service=new PatientData(f.runtime);const contexts=[];
 const originalFetch=globalThis.fetch, oldKey=process.env.GEMINI_API_KEY;process.env.GEMINI_API_KEY='synthetic-test-key';
 globalThis.fetch=async (_url,opts)=>{contexts.push(String(opts.body));return new Response(JSON.stringify({candidates:[{content:{parts:[{text:'TEST answer'}]}}],status:'completed',output:[{content:[{type:'output_text',text:'TEST answer'}]}],content:[{type:'text',text:'TEST answer'}]}),{status:200,headers:{'content-type':'application/json'}})};
 try {
  await service.askAiAboutReports(f.alice.id,'TEST question');
  assert.match(contexts[0],/TEST_HOLDER_DOC/);assert.match(contexts[0],/TEST_HOLDER_ENTRY/);assert.doesNotMatch(contexts[0],/TEST_DEPENDENT/);
  await service.askAiAboutReports(f.alice.id,'TEST question',d.id);
  assert.match(contexts[1],/TEST_DEPENDENT_DOC/);assert.match(contexts[1],/TEST_DEPENDENT_ENTRY/);assert.doesNotMatch(contexts[1],/TEST_HOLDER/);
  await service.askAiAboutReports(f.alice.id,'TEST question',undefined,undefined,undefined,f.dependent.id);
  assert.match(contexts[2],/TEST_DEPENDENT_DOC/);assert.doesNotMatch(contexts[2],/TEST_HOLDER/);
  await assert.rejects(()=>service.askAiAboutReports(f.alice.id,'TEST question',undefined,undefined,undefined,f.otherDependent.id),{status:404});
  assert.equal(contexts.length,3);
 } finally {globalThis.fetch=originalFetch;if(oldKey===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=oldKey;}
});
test('Phase 1.4: doctor and call-center approval both preserve dependent identity',async t=>{
 const f=await bookingFixture(t);
 await f.owner.membership.create({data:{companyId:f.company.id,userId:f.bob.id,role:'CALL_CENTER'}});
 for(const target of ['DOCTOR','CALL_CENTER']){
  const d=await doc(f,f.dependent.id,'TEST '+target);
  const request=await f.owner.prescriptionReviewRequest.create({data:{patientId:f.alice.patientId,documentId:d.id,companyId:f.company.id,target,title:'TEST review',...(target==='DOCTOR'?{assignedDoctorId:f.doctor.id}:{})}});
  const path=target==='DOCTOR'?'/doctor/review-requests/'+request.id+'/respond':'/call-center/reviews/'+request.id+'/decide';
  await f.api('POST',path,target==='DOCTOR'?f.doctor:f.bob,201,{status:'VERIFIED',reviewerNote:'TEST'});
  const e=await f.owner.medicalEntry.findFirstOrThrow({where:{documentId:d.id}});assert.equal(e.dependentId,f.dependent.id);
 }
 assert.deepEqual((await f.api('GET','/me/medical-entries',f.alice,200)).items,[]);
});
