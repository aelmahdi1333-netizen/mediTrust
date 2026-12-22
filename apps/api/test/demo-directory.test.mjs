import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {bookingFixture} from './booking-fixture.mjs';
import {seedDemoDirectory,removeDemoDirectory} from '../prisma/demo-directory.mjs';
import {cairoTimestamp,cairoDate,cairoLocalInstant} from '../../../dist/cairo-time.js';
const keys=(object,expected)=>assert.deepEqual(Object.keys(object).sort(),expected.split(' ').sort());
const providerKeys='id companyId name type area addressLine city phone emergencyPhone open24Hours photoPath photoUrl address specialtyIds';
const doctorKeys='doctorUserId name title specialtyId specialtyNameAr specialtyNameEn providerId providerName photoPath photoUrl nextAvailableAt canBook';
const apptKeys='id status scheduledFor durationMinutes reason patientId dependentId dependentName doctorUserId doctorName specialtyNameAr providerId providerName providerArea createdAt cancelledAt cancelReason';
test('Cairo timestamp uses facility offset independent of server TZ and across DST',()=>{
 const dates=[new Date('2026-04-23T21:59:00Z'),new Date('2026-04-23T22:01:00Z'),new Date('2026-12-22T07:30:00Z')];
 const original=process.env.TZ;
 try{
  process.env.TZ='America/New_York';const one=dates.map(cairoTimestamp);
  process.env.TZ='Asia/Dubai';assert.deepEqual(dates.map(cairoTimestamp),one);
  assert.match(one[0],/T23:59:00\.000\+02:00$/);
  assert.match(one[1],/^2026-04-24T01:01:00\.000\+03:00$/);
  assert.match(one[2],/T09:30:00\.000\+02:00$/);
  for(const [i,s] of one.entries()){assert.equal(Date.parse(s),dates[i].getTime());assert.equal(s.slice(0,10),cairoDate(dates[i]));}
  assert.match(cairoTimestamp(cairoLocalInstant('2026-04-24',9,30)),/T09:30:00\.000\+03:00$/);
 }finally{if(original===undefined)delete process.env.TZ;else process.env.TZ=original;}
});
test('demo seed idempotency, marker integrity, existing contract flow and safe cleanup', {timeout:60000},async t=>{
 const f=await bookingFixture(t),now=new Date();
 const docIds=[],aiIds=[];
 async function document(patientId,providerId,dependentId=null){const id=randomUUID();docIds.push(id);return f.owner.document.create({data:{id,patientId,providerId,dependentId,kind:'LAB_REPORT',status:'FAILED',objectKey:'test/'+id,sha256:id.replaceAll('-','').repeat(2)}});}
 async function question(patientId){const id=randomUUID();aiIds.push(id);return f.owner.aiQuestion.create({data:{id,patientId,question:'TEST question',answer:'TEST answer',model:'TEST model'}});}
 const counts=async()=>{const [r]=await f.owner.$queryRaw`SELECT
 (SELECT count(*)::int FROM "User" WHERE is_demo) AS users,
 (SELECT count(*)::int FROM "Company" WHERE is_demo) AS companies,
 (SELECT count(*)::int FROM "Membership" WHERE is_demo) AS memberships,
 (SELECT count(*)::int FROM "Provider" WHERE is_demo) AS providers,
 (SELECT count(*)::int FROM "Specialty" WHERE is_demo) AS specialties,
 (SELECT count(*)::int FROM "ProviderSpecialty" WHERE is_demo) AS links,
 (SELECT count(*)::int FROM "DoctorProfile" WHERE is_demo) AS doctors,
 (SELECT count(*)::int FROM "AvailabilitySlot" WHERE is_demo) AS slots,
 (SELECT count(*)::int FROM "Appointment" WHERE is_demo) AS bookings,
 (SELECT count(*)::int FROM "PatientProfile" WHERE is_demo) AS patients`;return r;};
 try{
  const holderDoc=await document(f.alice.patientId,f.provider.id);
  await question(f.alice.patientId);
  const before=await f.api('GET','/operations/analytics',f.operator,200);
  assert.ok(before.totals.totalDocuments>=1&&before.totals.aiQuestionsTotal>=1);
  await seedDemoDirectory(f.owner,now);
  const first=await counts();
  const [demoPatient]=await f.owner.$queryRaw`SELECT id FROM "PatientProfile" WHERE is_demo`;
  const demoDoc=await document(demoPatient.id,null),demoQuestion=await question(demoPatient.id);
  const after=await f.api('GET','/operations/analytics',f.operator,200);
  assert.deepEqual(after,before,'Demo rows must not inflate any analytics counter or chart');
  await f.owner.document.delete({where:{id:demoDoc.id}});await f.owner.aiQuestion.delete({where:{id:demoQuestion.id}});
  assert.equal(first.providers,6);assert.equal(first.specialties,12);assert.equal(first.doctors,30);assert.equal(first.companies,6);assert.equal(first.users,32);assert.equal(first.memberships,30);assert.equal(first.links,30);assert.equal(first.patients,1);assert.ok(first.slots>0&&first.bookings>0);
  await assert.rejects(()=>f.owner.$executeRaw`UPDATE "Provider" SET is_demo=false WHERE is_demo=true`);
  const repeat=await seedDemoDirectory(f.owner,now);assert.equal(repeat.slotsCreated,0);assert.equal(repeat.bookingsCreated,0);assert.deepEqual(await counts(),first);
  const [unmarked]=await f.owner.$queryRaw`SELECT (
   (SELECT count(*) FROM "AvailabilitySlot" s JOIN "DoctorProfile" d ON d.id=s."doctorProfileId" WHERE d.is_demo AND NOT s.is_demo)
   +(SELECT count(*) FROM "Appointment" a JOIN "PatientProfile" p ON p.id=a."patientId" WHERE p.is_demo AND NOT a.is_demo)
   +(SELECT count(*) FROM "Membership" m JOIN "User" u ON u.id=m."userId" WHERE u.is_demo AND NOT m.is_demo)
  )::int AS n`;assert.equal(unmarked.n,0);
  const list=await f.api('GET','/me/providers?q='+encodeURIComponent('تجريبي')+'&limit=3',f.alice,200);
  keys(list,'items nextCursor');assert.equal(list.items.length,3);assert.ok(list.nextCursor);
  const page2=await f.api('GET','/me/providers?q='+encodeURIComponent('تجريبي')+'&limit=3&cursor='+encodeURIComponent(list.nextCursor),f.alice,200);
  assert.equal(new Set([...list.items,...page2.items].map(x=>x.id)).size,6);
  for(const provider of [...list.items,...page2.items]){keys(provider,providerKeys);assert.match(provider.name,/تجريبي/);assert.equal(provider.photoPath,null);}
  const provider=list.items[0],root='/me/providers/'+provider.id;
  const detail=await f.api('GET',root,f.alice,200);keys(detail,'provider specialties doctors');
  assert.equal(detail.doctors.length,5);
  const spec=(await f.api('GET',root+'/specialties',f.alice,200)).items;assert.equal(spec.length,5);
  for(const x of spec){keys(x,'id nameAr nameEn doctorCount');assert.equal(x.doctorCount,1);}
  const flatSpecs=await f.api('GET','/me/specialties',f.alice,200);assert.equal(flatSpecs.items.filter(x=>x.id!==f.doctorProfile.specialtyId).reduce((n,x)=>n+x.doctorCount,0),30);
  const flatDoctors=await f.api('GET','/me/doctors?q='+encodeURIComponent('تجريبي')+'&limit=50',f.alice,200);assert.equal(flatDoctors.items.length,30);for(const d of flatDoctors.items){keys(d,doctorKeys);assert.match(d.name,/تجريبي/);}
  const doctor=(await f.api('GET',root+'/specialties/'+spec[0].id+'/doctors',f.alice,200)).items[0];
  const doctorUrl='/me/doctors/'+doctor.doctorUserId;
  const card=(await f.api('GET',doctorUrl+'?providerId='+provider.id+'&specialtyId='+spec[0].id,f.alice,200)).doctor;
  keys(card,doctorKeys+' bioAr bioEn languages qualifications yearsOfExperience providers');assert.equal(card.canBook,true);
  const from=cairoDate(now),to=new Date(Date.parse(from+'T00:00:00Z')+13*86400000).toISOString().slice(0,10);
  const availability=await f.api('GET',doctorUrl+'/availability?providerId='+provider.id+'&from='+from+'&to='+to,f.alice,200);
  keys(availability,'days');
  const slots=availability.days.flatMap(day=>{keys(day,'date slots');assert.ok(day.slots.length);for(const s of day.slots){keys(s,'slotId providerId startsAt endsAt');assert.equal(s.startsAt.slice(0,10),day.date);assert.match(s.startsAt,/\+0[23]:00$/);assert.equal(s.providerId,provider.id);}return day.slots;});
  const selected=slots.filter(s=>Date.parse(s.startsAt)>now.getTime()+3*3600000);assert.ok(selected.length>=3);
  const book=async(s,dependentId)=>{const result=await f.api('POST','/me/appointments',f.alice,201,{providerId:provider.id,doctorUserId:doctor.doctorUserId,specialtyId:spec[0].id,slotId:s.slotId,dependentId},randomUUID());keys(result.appointment,apptKeys);assert.equal(result.appointment.scheduledFor,s.startsAt);return result.appointment;};
  const a=await book(selected[0],null);await f.api('POST','/me/appointments/'+a.id+'/cancel',f.alice,200,{});
  const b=await book(selected[1],f.dependent.id);assert.equal(b.dependentId,f.dependent.id);
  const moved=(await f.api('POST','/me/appointments/'+b.id+'/reschedule',f.alice,200,{slotId:selected[2].slotId})).appointment;assert.equal(moved.scheduledFor,selected[2].startsAt);
  const read=await f.api('GET','/me/appointments?dependentId='+f.dependent.id,f.alice,200);assert.equal(read.items[0].id,b.id);keys(read.items[0],apptKeys);
  const dependentDoc=await document(f.alice.patientId,provider.id,f.dependent.id);
  const secondDoc=await document(f.alice.patientId,provider.id);
  const docs=await f.api('GET','/me/documents',f.alice,200);assert.ok(Array.isArray(docs));
  assert.equal(docs.find(d=>d.id===holderDoc.id).dependentId,null);
  assert.equal(docs.find(d=>d.id===dependentDoc.id).dependentId,f.dependent.id);
  const scoped=await f.api('GET','/me/documents?dependentId='+f.dependent.id,f.alice,200);
  assert.deepEqual(scoped.map(d=>[d.id,d.dependentId]),[[dependentDoc.id,f.dependent.id]]);
  await assert.rejects(()=>removeDemoDirectory(f.owner),e=>/Appointment: 2/.test(e.message)&&/Document: 2/.test(e.message)&&/first/.test(e.message));
  assert.deepEqual(await counts(),first);
  assert.equal(await f.owner.document.count({where:{id:{in:[holderDoc.id,dependentDoc.id,secondDoc.id]}}}),3);
  assert.equal(await f.owner.appointment.count({where:{patientId:f.alice.patientId}}),2);
  await f.owner.document.deleteMany({where:{id:{in:[dependentDoc.id,secondDoc.id]}}});
  await f.api('POST','/me/appointments/'+b.id+'/cancel',f.alice,200,{});
  await f.owner.appointment.deleteMany({where:{patientId:f.alice.patientId}});
  const topup=await seedDemoDirectory(f.owner,new Date(now.getTime()+86400000));assert.ok(topup.slotsCreated>0);
  await removeDemoDirectory(f.owner);assert.ok(Object.values(await counts()).every(v=>v===0));
  assert.ok(await f.owner.document.findUnique({where:{id:holderDoc.id}}));
  assert.ok(await f.owner.provider.findUnique({where:{id:f.provider.id}}));assert.ok(await f.owner.user.findUnique({where:{id:f.alice.id}}));
 }finally{await f.owner.document.deleteMany({where:{id:{in:docIds}}});await f.owner.aiQuestion.deleteMany({where:{id:{in:aiIds}}});await f.owner.appointment.deleteMany({where:{patientId:f.alice.patientId}});await removeDemoDirectory(f.owner);}
});
