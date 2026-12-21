import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {bookingFixture} from './booking-fixture.mjs';
import {DoctorController} from '../../../dist/doctor.controller.js';
const blocked=(r)=>assert.equal(r.error,'ACCOUNT_NOT_ACTIVATED');
test('Phase 4: directly provisioned members, doctors, admins and operators are activated',async t=>{
 const f=await bookingFixture(t);
 const get=()=>f.owner.user.findUniqueOrThrow({where:{id:f.guest.id}});
 const {email}=await get();
 const reset=()=>f.owner.user.update({where:{id:f.guest.id},data:{activatedAt:null}});
 for (const role of ['MEMBER','DOCTOR']){
  await reset();
  await f.api('POST','/operations/companies/'+f.company.id+'/members',f.operator,201,{email,role,delivery:'direct'});
  assert.ok((await get()).activatedAt);
 }
 await reset();
 const company=(await f.api('POST','/operations/companies',f.operator,201,{name:'TEST admin '+f.tag,adminEmail:email,delivery:'direct'})).company;
 try {assert.ok((await get()).activatedAt);} finally {
  await f.owner.auditEvent.deleteMany({where:{companyId:company.id}});
  await f.owner.membership.deleteMany({where:{companyId:company.id}});
  await f.owner.company.delete({where:{id:company.id}});
 }
 await reset();
 await f.api('POST','/operations/accounts/'+f.guest.id+'/role',f.operator,201,{platformRole:'OPERATOR'});
 assert.ok((await get()).activatedAt);
 const newEmail='new-operator-'+f.tag+'@example.test';
 const created=await f.api('POST','/operations/accounts',f.operator,201,{email:newEmail,platformRole:'OPERATOR'});
 try {assert.ok((await f.owner.user.findUniqueOrThrow({where:{id:created.id}})).activatedAt);} finally {
  await f.owner.patientProfile.deleteMany({where:{userId:created.id}});
  await f.owner.user.delete({where:{id:created.id}});
 }
});
test('Phase 4: pending active-member accounts remain guests and cannot write notifications, push, AI or reviews',async t=>{
 const f=await bookingFixture(t);
 await f.owner.membership.createMany({data:[
  {userId:f.guest.id,companyId:f.company.id,role:'MEMBER'},
  {userId:f.guest.id,companyId:f.company.id,role:'CALL_CENTER'},
  {userId:f.guest.id,companyId:f.company.id,role:'DOCTOR'}
 ]});
 assert.equal((await f.api('GET','/me',f.guest,200)).isGuest,true);
 const id=randomUUID(), endpoint='https://example.test/push';
 for(const [path,body] of [
  ['/me/notifications/'+id+'/read',{}],['/me/notifications/read-all',{}],
  ['/me/push/subscribe',{endpoint,p256dh:'1234567890',auth:'123456'}],['/me/push/unsubscribe',{endpoint}],
  ['/me/ai-config',{}],['/me/ai-questions',{question:'TEST question'}],
  ['/call-center/reviews/'+id+'/decide',{status:'VERIFIED'}],
  ['/doctor/review-requests/'+id+'/respond',{status:'VERIFIED',reviewerNote:'TEST'}],
  ['/doctor/patients/'+f.alice.id+'/entries',{kind:'CONDITION',title:'TEST'}]
 ])blocked(await f.api('POST',path,f.guest,403,body));
});
test('Phase 4: pending doctor cannot enter upload or entry write paths',async()=>{
 const c=new DoctorController({membership:{findMany:async()=>[{companyId:'c',company:{id:'c',name:'TEST'}}]}},{current:async()=>({id:'d',activatedAt:null})});
 const gate=e=>e.getStatus()===403&&e.getResponse().error==='ACCOUNT_NOT_ACTIVATED';
 await assert.rejects(()=>c.addPatientDocument({},'p','image/png',{kind:'LAB_REPORT'},Buffer.from('test')),gate);
 await assert.rejects(()=>c.addPatientEntry({},'p',{kind:'CONDITION',title:'TEST'}),gate);
});
