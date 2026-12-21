import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {bookingFixture} from './booking-fixture.mjs';
const input=(f,slotId)=>({doctorUserId:f.doctor.id,providerId:f.provider.id,specialtyId:f.doctorProfile.specialtyId,slotId});
test('Phase 3: booking retains its specialty after doctor changes specialty',async t=>{
 const f=await bookingFixture(t), first=await f.slot(), second=await f.slot(120);
 const a=(await f.api('POST','/me/appointments',f.alice,201,input(f,first),randomUUID())).appointment;
 assert.equal((await f.owner.appointment.findUniqueOrThrow({where:{id:a.id}})).specialtyId,f.doctorProfile.specialtyId);
 // Removing the doctor's specialty is enough to demonstrate that the old response must not change.
 await f.owner.doctorProfile.update({where:{id:f.doctorProfile.id},data:{specialtyId:null}});
 const list=await f.api('GET','/me/appointments',f.alice,200);
 assert.equal(list.items[0].specialtyNameAr,a.specialtyNameAr);
 await f.api('POST','/me/appointments/'+a.id+'/reschedule',f.alice,409,{slotId:second});
});
test('Phase 3: removed facility specialty blocks both directory steps and booking',async t=>{
 const f=await bookingFixture(t),slot=await f.slot();
 await f.owner.providerSpecialty.deleteMany({where:{providerId:f.provider.id}});
 const root='/me/providers/'+f.provider.id+'/specialties';
 assert.deepEqual((await f.api('GET',root,f.alice,200)).items,[]);
 assert.deepEqual((await f.api('GET',root+'/'+f.doctorProfile.specialtyId+'/doctors',f.alice,200)).items,[]);
 await f.api('POST','/me/appointments',f.alice,409,input(f,slot),randomUUID());
 assert.equal((await f.owner.availabilitySlot.findUniqueOrThrow({where:{id:slot}})).status,'OPEN');
});
test('Phase 3: terminated membership and deactivated facility prevent booking',async t=>{
 const f=await bookingFixture(t),slot=await f.slot();
 await f.owner.membership.updateMany({where:{companyId:f.company.id,userId:f.doctor.id},data:{endedAt:new Date()}});
 await f.api('POST','/me/appointments',f.alice,409,input(f,slot),randomUUID());
 await f.owner.membership.create({data:{companyId:f.company.id,userId:f.doctor.id,role:'DOCTOR'}});
 await f.owner.provider.update({where:{id:f.provider.id},data:{active:false}});
 await f.api('POST','/me/appointments',f.alice,409,input(f,slot),randomUUID());
 assert.equal((await f.owner.availabilitySlot.findUniqueOrThrow({where:{id:slot}})).status,'OPEN');
});
test('Phase 3: concurrent dependent removal and booking cannot orphan an appointment',async t=>{
 const f=await bookingFixture(t),slot=await f.slot();
 const [book,del]=await Promise.all([
  f.request('POST','/me/appointments',f.alice,{...input(f,slot),dependentId:f.dependent.id},randomUUID()),
  f.request('POST','/me/dependents/'+f.dependent.id+'/delete',f.alice,{})
 ]);
 if(book.status===201)assert.equal(del.status,409);
 else {assert.equal(book.status,403);assert.equal(del.status,201);}
 assert.equal(await f.owner.appointment.count({where:{slotId:slot}}),book.status===201?1:0);
});
test('Phase 3: concurrent purge and booking cannot strand a booked slot',async t=>{
 const f=await bookingFixture(t),slot=await f.slot();
 const req=await f.owner.supportRequest.create({data:{userId:f.alice.id,kind:'DELETION',message:'TEST purge'}});
 const [book,purge]=await Promise.all([
  f.request('POST','/me/appointments',f.alice,input(f,slot),randomUUID()),
  f.request('POST','/operations/deletion-requests/'+req.id+'/execute',f.operator,{})
 ]);
 assert.equal(purge.status,201);
 assert.ok([201,401,403].includes(book.status),JSON.stringify(book));
 assert.equal(await f.owner.appointment.count({where:{patientId:f.alice.patientId}}),0);
 assert.equal((await f.owner.availabilitySlot.findUniqueOrThrow({where:{id:slot}})).status,'OPEN');
});
