import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {bookingFixture} from './booking-fixture.mjs';
const input=(f,slotId)=>({doctorUserId:f.doctor.id,providerId:f.provider.id,specialtyId:f.doctorProfile.specialtyId,slotId});
const pdf=()=>Buffer.from('%PDF-1.4\n%TEST '+randomUUID()+'\n%%EOF\n');
async function upload(f,patient,companyId,bytes,expected){
 const res=await fetch(f.base+'/doctor/patients/'+patient.id+'/documents?kind=LAB_REPORT&provider=manual&companyId='+companyId,{method:'POST',headers:{Authorization:'Bearer '+f.doctor.token,'Content-Type':'application/pdf'},body:bytes});
 const body=await res.json();assert.equal(res.status,expected,JSON.stringify(body));return body;
}
test('Phase 2.1: runtime slot updates require an owned confirmed appointment, even with a different patient context',async t=>{
 const f=await bookingFixture(t),open=await f.slot(),booked=await f.slot(120);
 const second=await f.secondFacility();
 const cross=(await f.api('POST','/operations/directory/slots',f.operator,201,{...f.slotBody(240),providerId:second.id})).id;
 const update=(slotId,status,patientId)=>f.runtime.$transaction(async tx=>{
  if(patientId)await tx.$queryRaw`SELECT set_config('medical.patient_id', ${patientId}, true)`;
  return tx.availabilitySlot.updateMany({where:{id:slotId},data:{status}});
 });
 assert.equal((await update(open,'BOOKED')).count,0);
 assert.equal((await update(cross,'BOOKED',f.alice.patientId)).count,0);
 const a=(await f.api('POST','/me/appointments',f.alice,201,input(f,booked),randomUUID())).appointment;
 assert.equal((await update(booked,'OPEN',f.bob.patientId)).count,0);
 assert.equal((await update(booked,'CLOSED',f.alice.patientId).catch(()=>({count:0}))).count,0);
 assert.equal((await f.owner.availabilitySlot.findUniqueOrThrow({where:{id:booked}})).status,'BOOKED');
 await f.api('POST','/me/appointments/'+a.id+'/reschedule',f.alice,200,{slotId:open});
 await f.api('POST','/me/appointments/'+a.id+'/cancel',f.alice,200,{});
 for(const id of [open,booked,cross])assert.equal((await f.owner.availabilitySlot.findUniqueOrThrow({where:{id}})).status,'OPEN');
});
test('Phase 2.2: doctor cannot write to unrelated patient; active hospital relationship or own appointment permits writes',async t=>{
 const f=await bookingFixture(t),body={companyId:f.company.id,kind:'CONDITION',title:'TEST condition'};
 const path='/doctor/patients/'+f.alice.id+'/entries';
 await f.api('POST',path,f.doctor,403,body);
 await upload(f,f.alice,f.company.id,pdf(),403);
 assert.equal(await f.owner.medicalEntry.count({where:{patientId:f.alice.patientId}}),0);
 assert.equal(await f.owner.document.count({where:{patientId:f.alice.patientId}}),0);
 await f.owner.membership.create({data:{companyId:f.company.id,userId:f.alice.id,role:'MEMBER'}});
 await f.api('POST',path,f.doctor,201,body);
 await upload(f,f.alice,f.company.id,pdf(),201);
 await f.owner.membership.updateMany({where:{companyId:f.company.id,userId:f.alice.id},data:{endedAt:new Date()}});
 await f.api('POST',path,f.doctor,403,body);
 const slot=await f.slot(),depSlot=await f.slot(120);
 await f.api('POST','/me/appointments',f.alice,201,{...input(f,depSlot),dependentId:f.dependent.id},randomUUID());
 await f.api('POST',path,f.doctor,403,body);
 await f.api('POST','/me/appointments',f.alice,201,input(f,slot),randomUUID());
 await f.api('POST',path,f.doctor,201,body);
 await upload(f,f.alice,f.company.id,pdf(),201);
});
test('Phase 2.3: rejected document re-upload changes provider to the current hospital',async t=>{
 const f=await bookingFixture(t),other=await f.secondFacility(),bytes=pdf();
 await f.owner.membership.create({data:{companyId:f.company.id,userId:f.alice.id,role:'MEMBER'}});
 const first=await upload(f,f.alice,f.company.id,bytes,201);
 assert.equal((await f.owner.document.findUniqueOrThrow({where:{id:first.documentId}})).providerId,f.provider.id);
 await f.owner.document.update({where:{id:first.documentId},data:{status:'REJECTED'}});
 await f.owner.membership.updateMany({where:{companyId:f.company.id,userId:f.alice.id},data:{endedAt:new Date()}});
 await f.owner.membership.create({data:{companyId:other.companyId,userId:f.alice.id,role:'MEMBER'}});
 const again=await upload(f,f.alice,other.companyId,bytes,201);
 assert.equal(again.documentId,first.documentId);
 assert.equal((await f.owner.document.findUniqueOrThrow({where:{id:again.documentId}})).providerId,other.id);
});
