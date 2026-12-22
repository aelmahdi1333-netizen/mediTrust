import 'dotenv/config';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {PrismaPg} from '@prisma/adapter-pg';
import {PrismaClient,Prisma} from '../../../dist/generated/prisma/client.js';
import {cairoDate,cairoLocalInstant} from '../../../dist/cairo-time.js';

// Stable namespace: never take over a pre-existing non-demo row, even on a key collision.
const namespace='meditrust:directory-demo:v1:';
function id(key){
 const h=createHash('sha256').update(namespace+key).digest('hex').slice(0,32);
 return h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-8'+h.slice(17,20)+'-'+h.slice(20);
}
const tables=['User','Company','Membership','PatientProfile','Provider','Specialty','ProviderSpecialty','DoctorProfile','AvailabilitySlot','Appointment'];
function table(name){if(!tables.includes(name))throw Error('Unknown demo table');return Prisma.raw('"'+name+'"');}
const specialties=[
 ['internal','باطنة','Internal Medicine'],['cardio','قلب','Cardiology'],['ortho','عظام','Orthopedics'],
 ['pediatric','أطفال','Pediatrics'],['obgyn','نساء وتوليد','Obstetrics and Gynecology'],['derma','جلدية','Dermatology'],
 ['eye','عيون','Ophthalmology'],['ent','أنف وأذن وحنجرة','ENT'],['dental','أسنان','Dentistry'],
 ['neuro','مخ وأعصاب','Neurology'],['uro','مسالك بولية','Urology'],['radio','أشعة','Radiology']
];
const facilities=[
 ['cairo','مستشفى 01 — تجريبي','HOSPITAL','القاهرة','مدينة نصر',[0,1,2,3,4]],
 ['giza','عيادة 02 — تجريبي','CLINIC','الجيزة','الدقي',[5,6,7,8,9]],
 ['alex','مستشفى 03 — تجريبي','HOSPITAL','الإسكندرية','سموحة',[10,11,0,2,4]],
 ['mansoura','عيادة 04 — تجريبي','CLINIC','المنصورة','حي الجامعة',[1,3,5,6,8]],
 ['tanta','مستشفى 05 — تجريبي','HOSPITAL','طنطا','وسط المدينة',[7,9,10,11,0]],
 ['ismailia','عيادة 06 — تجريبي','CLINIC','الإسماعيلية','وسط المدينة',[2,3,4,5,6]]
];
async function ensure(tx,name,key,create){
 const rowId=id(key);
 const [found]=await tx.$queryRaw(Prisma.sql`SELECT is_demo FROM ${table(name)} WHERE id=${rowId}::uuid`);
 if(found){if(!found.is_demo)throw Error('Demo key collision: '+name);return rowId;}
 await create(rowId);
 await tx.$executeRaw(Prisma.sql`UPDATE ${table(name)} SET is_demo=true WHERE id=${rowId}::uuid`);
 return rowId;
}
async function markSlots(tx, ids){
 if(!ids.length)return;
 await tx.$executeRaw(Prisma.sql`UPDATE "AvailabilitySlot" SET is_demo=true WHERE id IN (${Prisma.join(ids.map(x=>Prisma.sql`${x}::uuid`))})`);
}
function datePlus(date,days){return new Date(Date.parse(date+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);}
export async function seedDemoDirectory(db,now=new Date()){
 return db.$transaction(async tx=>{
  await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtextextended('meditrust-directory-demo-v1',0))) AS lock`;
  const requester=await ensure(tx,'User','requester',rowId=>tx.user.create({data:{id:rowId,subject:namespace+'requester',email:'directory-requester@demo.invalid',displayName:'حساب إعداد — تجريبي',activatedAt:now,disabledAt:now}}));
  const demoPatient=await ensure(tx,'User','patient',rowId=>tx.user.create({data:{id:rowId,subject:namespace+'patient',email:'directory-patient@demo.invalid',displayName:'مريض — تجريبي',activatedAt:now,disabledAt:now}}));
  const patientId=await ensure(tx,'PatientProfile','patient-profile',rowId=>tx.patientProfile.create({data:{id:rowId,userId:demoPatient}}));
  const demoDepId=id('dependent:demo-child');
  const existingDep=await tx.familyDependent.findUnique({where:{id:demoDepId},select:{id:true,patientId:true}});
  if(!existingDep){
   await tx.familyDependent.create({data:{id:demoDepId,patientId,fullName:'تابع تجريبي — طفل',relation:'CHILD'}});
  }else if(existingDep.patientId!==patientId){
   throw Error('Demo key collision: FamilyDependent');
  }
  const ids=[];
  for(const [i,[code,nameAr,nameEn]] of specialties.entries()){
   ids.push(await ensure(tx,'Specialty','specialty:'+code,rowId=>tx.specialty.create({data:{id:rowId,code:'demo-v1-'+code,nameAr,nameEn,sortOrder:i,active:true}})));
  }
  let slotsCreated=0,bookingsCreated=0;
  for(const [fi,[key,name,type,city,area,assigned]] of facilities.entries()){
   const companyId=await ensure(tx,'Company','company:'+key,rowId=>tx.company.create({data:{id:rowId,name,type:'HOSPITAL',status:'ACTIVE',requesterId:requester,activatedAt:now}}));
   const providerId=await ensure(tx,'Provider','provider:'+key,rowId=>tx.provider.create({data:{id:rowId,companyId,name,type,area,city,addressLine:'عنوان توضيحي غير حقيقي — تجريبي',phone:null,emergencyPhone:null,open24Hours:type==='HOSPITAL',active:true}}));
   for(const si of assigned){
    const specialtyId=ids[si];
    const [link]=await tx.$queryRaw`SELECT is_demo FROM "ProviderSpecialty" WHERE "providerId"=${providerId}::uuid AND "specialtyId"=${specialtyId}::uuid`;
    if(link&&!link.is_demo)throw Error('Non-demo provider-specialty link collision');
    if(!link){
     await tx.providerSpecialty.create({data:{providerId,specialtyId}});
     await tx.$executeRaw`UPDATE "ProviderSpecialty" SET is_demo=true WHERE "providerId"=${providerId}::uuid AND "specialtyId"=${specialtyId}::uuid`;
    }
   }
   for(const [di,si] of assigned.entries()){
    const keyDoctor=key+':'+di, n=fi*5+di+1, specialtyId=ids[si];
    const userId=await ensure(tx,'User','doctor-user:'+keyDoctor,rowId=>tx.user.create({data:{id:rowId,subject:namespace+'doctor:'+keyDoctor,email:'directory-doctor-'+n+'@demo.invalid',displayName:'طبيب '+String(n).padStart(2,'0')+' — تجريبي',activatedAt:now}}));
    await ensure(tx,'Membership','doctor-membership:'+keyDoctor,rowId=>tx.membership.create({data:{id:rowId,companyId,userId,role:'DOCTOR'}}));
    const doctorProfileId=await ensure(tx,'DoctorProfile','doctor:'+keyDoctor,rowId=>tx.doctorProfile.create({data:{id:rowId,userId,specialtyId,title:'أخصائي '+specialties[si][1]+' — تجريبي',bioAr:'ملف طبيب افتراضي لاختبار الحجز فقط.',bioEn:'Fictional clinician for booking demonstrations only.',qualifications:'بكالوريوس الطب والجراحة، دراسات تخصصية (تجريبي)',yearsOfExperience:3+n%17,languages:n%3===0?['العربية','English']:['العربية'],active:true}}));
    const rows=[], bookCandidates=new Set();
    // Working days: six days per week, rotating rest day; two-hour morning or evening clinic.
    const today=cairoDate(now);
    for(let day=0;day<14;day++){
     const date=datePlus(today,day),weekday=new Date(date+'T00:00:00Z').getUTCDay();
     if(weekday===n%7)continue;
     const startHour=di%2===0?9:15;
     for(let i=0;i<4;i++){
      const startsAt=cairoLocalInstant(date,startHour+Math.floor(i/2),(i%2)*30);
      if(startsAt.getTime()<=now.getTime()+60*60000)continue;
      const slotId=id('slot:'+keyDoctor+':'+startsAt.toISOString());
      rows.push({id:slotId,doctorProfileId,providerId,startsAt,endsAt:new Date(startsAt.getTime()+30*60000),status:'OPEN'});
      if(n%5===0&&i===0)bookCandidates.add(slotId);
     }
    }
    // Only newly inserted demo slots become booked samples; existing bookings are never overwritten.
    const inserted=await tx.availabilitySlot.createManyAndReturn({data:rows,skipDuplicates:true,select:{id:true,startsAt:true}});
    await markSlots(tx,inserted.map(x=>x.id));slotsCreated+=inserted.length;
    for(const slot of inserted.filter(x=>bookCandidates.has(x.id))){
     await ensure(tx,'Appointment','appointment:'+slot.id,rowId=>tx.appointment.create({data:{id:rowId,patientId,createdByUserId:demoPatient,doctorProfileId,providerId,specialtyId,slotId:slot.id,scheduledFor:slot.startsAt,durationMinutes:30,reason:'حجز تجريبي',status:'CONFIRMED'}}));
     await tx.availabilitySlot.update({where:{id:slot.id},data:{status:'BOOKED'}});bookingsCreated++;
    }
   }
  }
  return {providers:facilities.length,specialties:specialties.length,doctors:30,slotsCreated,bookingsCreated};
 },{timeout:120000});
}
class DemoRemovalBlocked extends Error {
 constructor(counts){
  const blockers=Object.entries(counts).filter(([,count])=>count>0).map(([table,count])=>table+': '+count);
  super('Demo removal refused — blocking rows ('+blockers.join(', ')+'). Resolve or delete these records first through authorized workflows; no rows were removed.');
 }
}
export async function removeDemoDirectory(db){
 return db.$transaction(async tx=>{
  await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtextextended('meditrust-directory-demo-v1',0))) AS lock`;
  // Keep the preflight stable until deletion; never cascade into non-demo rows.
  await tx.$executeRaw`LOCK TABLE "Appointment", "Document", "ProviderSpecialty", "IdempotencyKey", "PushSubscription" IN SHARE ROW EXCLUSIVE MODE`;
  const [blocked]=await tx.$queryRaw`SELECT
    (SELECT count(*)::int FROM "Appointment" a
       JOIN "PatientProfile" p ON p.id=a."patientId"
       JOIN "User" u ON u.id=a."createdByUserId"
       JOIN "DoctorProfile" d ON d.id=a."doctorProfileId"
       JOIN "Provider" f ON f.id=a."providerId"
       LEFT JOIN "Specialty" s ON s.id=a."specialtyId"
       LEFT JOIN "AvailabilitySlot" t ON t.id=a."slotId"
       WHERE NOT a.is_demo AND (p.is_demo OR u.is_demo OR d.is_demo OR f.is_demo OR s.is_demo OR t.is_demo)) AS "Appointment",
    (SELECT count(*)::int FROM "Document" d JOIN "PatientProfile" p ON p.id=d."patientId"
       LEFT JOIN "Provider" f ON f.id=d."providerId" WHERE p.is_demo OR f.is_demo) AS "Document",
    (SELECT count(*)::int FROM "ProviderSpecialty" x JOIN "Provider" p ON p.id=x."providerId"
       JOIN "Specialty" s ON s.id=x."specialtyId" WHERE NOT x.is_demo AND (p.is_demo OR s.is_demo)) AS "ProviderSpecialty",
    (SELECT count(*)::int FROM "IdempotencyKey" k JOIN "Appointment" a ON a.id=k."appointmentId" WHERE a.is_demo) AS "IdempotencyKey",
    (SELECT count(*)::int FROM "PushSubscription" s JOIN "User" u ON u.id=s."userId" WHERE u.is_demo) AS "PushSubscription"`;
  if(Object.values(blocked).some(count=>count>0))throw new DemoRemovalBlocked(blocked);
  const removed={};
  removed.FamilyDependent=await tx.$executeRaw`DELETE FROM "FamilyDependent" WHERE id=${id('dependent:demo-child')}::uuid AND "patientId"=${id('patient-profile')}::uuid`;
  for(const name of ['Appointment','AvailabilitySlot','DoctorProfile','ProviderSpecialty','Provider','Specialty','Membership','Company','PatientProfile','User']){
   removed[name]=await tx.$executeRaw(Prisma.sql`DELETE FROM ${table(name)} WHERE is_demo=true`);
  }
  return removed;
 },{timeout:120000});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const command=process.argv[2];
 if(command!=='seed'&&command!=='remove')throw Error('Use seed or remove');
 const url=process.env.MIGRATION_DATABASE_URL;
 if(!url)throw Error('MIGRATION_DATABASE_URL is required (explicit migration-owner connection)');
 const db=new PrismaClient({adapter:new PrismaPg({connectionString:url})});
 try {console.log(JSON.stringify(await (command==='seed'?seedDemoDirectory(db):removeDemoDirectory(db))));}
 catch (error) {console.error(error instanceof DemoRemovalBlocked?error.message:'Demo operation failed; transaction rolled back. Check migration state, collisions or real references.');process.exitCode=1;}
 finally {await db.$disconnect();}
}
