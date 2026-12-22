import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Headers, HttpCode, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { createHash,randomUUID } from 'node:crypto';
import { Accounts,CurrentIdentity,OidcGuard,requireActivated,type Identity } from './auth.js';
import { cairoTimestamp } from './cairo-time.js';
import { Prisma } from './generated/prisma/client.js';
import { PatientData,patientAudit,lockBookingPatient } from './patient-data.js';
import { createUserNotification } from './v2-helpers.js';
import { appointmentLimits,bookableWindow,ClinicDirectory } from './clinic-directory.js';

const trim=({value}:{value:unknown})=>typeof value==='string'?value.trim():value;
class BookingInput {
 @IsUUID() doctorUserId!:string;
 @IsUUID() providerId!:string;
 @IsUUID() specialtyId!:string;
 @IsUUID() slotId!:string;
 @IsOptional() @IsUUID() dependentId?:string|null;
 @IsOptional() @Transform(trim) @IsString() @MaxLength(280) reason?:string|null;
}
class CancelInput {
 @IsOptional() @Transform(trim) @IsString() @MaxLength(280) reason?:string|null;
}
class RescheduleInput { @IsUUID() slotId!:string; }
class AppointmentQuery {
 @IsOptional() @IsIn(['upcoming','past','cancelled']) status?:'upcoming'|'past'|'cancelled';
 @IsOptional() @IsUUID() dependentId?:string;
 @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(50) limit?:number;
 @IsOptional() @IsString() @MaxLength(300) cursor?:string;
}
const appointmentSelect={id:true,status:true,scheduledFor:true,durationMinutes:true,reason:true,patientId:true,dependentId:true,
 dependent:{select:{fullName:true}},doctorProfile:{select:{userId:true,user:{select:{displayName:true}}}},specialty:{select:{nameAr:true}},
 provider:{select:{id:true,name:true,area:true}},createdAt:true,cancelledAt:true,cancelReason:true} as const;
type Row=Prisma.AppointmentGetPayload<{select:typeof appointmentSelect}>;
function serialize(a:Row){
 return {id:a.id,status:a.status,scheduledFor:cairoTimestamp(a.scheduledFor),durationMinutes:a.durationMinutes,reason:a.reason,patientId:a.patientId,
 dependentId:a.dependentId,dependentName:a.dependent?.fullName??null,doctorUserId:a.doctorProfile.userId,
 doctorName:a.doctorProfile.user.displayName||'Doctor',specialtyNameAr:a.specialty?.nameAr??null,
 providerId:a.provider.id,providerName:a.provider.name,providerArea:a.provider.area,createdAt:cairoTimestamp(a.createdAt),cancelledAt:a.cancelledAt?cairoTimestamp(a.cancelledAt):null,cancelReason:a.cancelReason};
}
type Tx=Prisma.TransactionClient;
type SlotRow={id:string;doctorProfileId:string;providerId:string;specialtyId:string|null;startsAt:Date;endsAt:Date;status:string};
function unavailable():never{throw new ConflictException('SLOT_UNAVAILABLE');}
function notCancellable():never{throw new ConflictException({statusCode:409,message:'APPOINTMENT_NOT_CANCELLABLE',error:'Conflict',cutoffMinutes:appointmentLimits().cutoffMinutes});}
async function verifyDependent(tx:Tx,patientId:string,dependentId:string|null|undefined){
 if(dependentId&&!await tx.familyDependent.findFirst({where:{id:dependentId,patientId},select:{id:true}}))throw new ForbiddenException('DEPENDENT_NOT_OWNED');
}
async function appointment(tx:Tx,patientId:string,id:string){
 const row=await tx.appointment.findFirst({where:{id,patientId},select:appointmentSelect});if(!row)throw new NotFoundException();return serialize(row);
}
async function lockSlot(tx:Tx,id:string,doctorUserId:string,providerId:string,specialtyId:string):Promise<SlotRow>{
 const [slot]=await tx.$queryRaw<SlotRow[]>`SELECT s.id,s."doctorProfileId",s."providerId",d."specialtyId",s."startsAt",s."endsAt",s.status::text AS status
 FROM "AvailabilitySlot" s JOIN "DoctorProfile" d ON d.id=s."doctorProfileId"
 JOIN "User" u ON u.id=d."userId" JOIN "Provider" p ON p.id=s."providerId" JOIN "Company" c ON c.id=p."companyId"
 LEFT JOIN "Specialty" sp ON sp.id=d."specialtyId"
 WHERE s.id=${id}::uuid AND d."userId"=${doctorUserId}::uuid
 AND d.active AND u."disabledAt" IS NULL AND p.active AND c.status='ACTIVE' AND (d."specialtyId" IS NULL OR sp.active)
 AND EXISTS(SELECT 1 FROM "Membership" m WHERE m."userId"=d."userId" AND m."companyId"=p."companyId" AND m.role='DOCTOR' AND m."endedAt" IS NULL)
`;
 if(!slot)unavailable();
 if(slot.providerId!==providerId.toLowerCase())throw new ConflictException('SLOT_FACILITY_MISMATCH');
 if(slot.specialtyId!==specialtyId.toLowerCase())throw new ConflictException('SLOT_SPECIALTY_MISMATCH');
 const [locked]=await tx.$queryRaw<{status:string|null}[]>`SELECT public.medical_lock_booking_slot(${id}::uuid) AS status`;
 if(locked?.status!=='OPEN')unavailable();
 const [relationship]=await tx.$queryRaw<{active:boolean}[]>`SELECT public.medical_lock_booking_relationship(${slot.doctorProfileId}::uuid,${slot.providerId}::uuid,${specialtyId}::uuid) AS active`;
 if(!relationship?.active)unavailable();
 const now=bookableWindow();
 if(slot.startsAt<now.from||slot.startsAt>now.to||slot.startsAt<=new Date())unavailable();
 return slot;
}
async function bookSlot(tx:Tx,id:string){
 const changed=await tx.availabilitySlot.updateMany({where:{id,status:'OPEN'},data:{status:'BOOKED'}});
 if(changed.count!==1)unavailable();
}
async function releaseSlot(tx:Tx,slotId:string|null){
 if(!slotId)return;
 const changed=await tx.availabilitySlot.updateMany({where:{id:slotId,status:'BOOKED'},data:{status:'OPEN'}});
 if(changed.count!==1)unavailable();
}
function reminderTime(slot:SlotRow){return new Date(Math.max(Date.now(),slot.startsAt.getTime()-60*60000));}
async function alert(tx:Tx,userId:string,event:'created'|'cancelled'|'rescheduled',id:string){
 const messages={created:'تم تأكيد موعد طبي. افتح ملفك الصحي للاطلاع على التفاصيل.',cancelled:'تم إلغاء موعد طبي. افتح ملفك الصحي للاطلاع على التفاصيل.',rescheduled:'تم تعديل موعد طبي. افتح ملفك الصحي للاطلاع على التفاصيل.'};
 await createUserNotification(tx,userId,'TASK_REMINDER','موعد طبي',messages[event]);
 await patientAudit(tx,userId,id,'medical.appointment.'+event);
}
type LockedAppointment={id:string;status:string;scheduledFor:Date;slotId:string|null;doctorProfileId:string;providerId:string;specialtyId:string|null;doctorUserId:string};
async function lockAppointment(tx:Tx,patientId:string,id:string){
 const [a]=await tx.$queryRaw<LockedAppointment[]>`SELECT a.id,a.status::text,a."scheduledFor",a."slotId",a."doctorProfileId",a."providerId",a."specialtyId",d."userId" AS "doctorUserId"
 FROM "Appointment" a JOIN "DoctorProfile" d ON d.id=a."doctorProfileId" WHERE a.id=${id}::uuid AND a."patientId"=${patientId}::uuid FOR UPDATE OF a`;
 if(!a)throw new NotFoundException();
 if(a.status!=='CONFIRMED'||a.scheduledFor.getTime()-Date.now()<=appointmentLimits().cutoffMinutes*60000)notCancellable();
 return a;
}
function appointmentCursor(raw?:string){
 if(!raw)return undefined;
 try{const v=JSON.parse(Buffer.from(raw,'base64url').toString('utf8'));if(!Array.isArray(v)||v.length!==2||typeof v[1]!=='string'||!(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v[1])))throw Error();const date=new Date(v[0]);if(!Number.isFinite(date.getTime())||date.toISOString()!==v[0])throw Error();return {date,id:v[1] as string};}catch{throw new BadRequestException('Invalid cursor');}
}
@Injectable()
export class AppointmentService {
 constructor(private readonly patients:PatientData,private readonly directory:ClinicDirectory){}
 async create(userId:string,key:unknown,dto:BookingInput){
  if(typeof key!=='string'||key.length<8||key.length>128||/[\x00-\x1f\x7f]/.test(key))throw new BadRequestException('Idempotency-Key must be 8 to 128 characters');
  const dependentId=dto.dependentId??null,reason=dto.reason??null;
  const hash=createHash('sha256').update(JSON.stringify({doctorUserId:dto.doctorUserId,providerId:dto.providerId.toLowerCase(),specialtyId:dto.specialtyId.toLowerCase(),slotId:dto.slotId,dependentId,reason})).digest('hex');
  return this.patients.scoped(userId,async(tx,patientId)=>{
   await lockBookingPatient(tx,patientId,userId);
   await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtextextended(${userId+':'+key},73))) AS lock`;
   const replay=await tx.idempotencyKey.findUnique({where:{userId_key:{userId,key}},select:{requestHash:true,appointmentId:true}});
   if(replay){if(replay.requestHash!==hash)throw new ConflictException('IDEMPOTENCY_KEY_REUSED');return {appointment:await appointment(tx,patientId,replay.appointmentId)};}
   if(dependentId){
    const owned=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "FamilyDependent" WHERE id=${dependentId}::uuid AND "patientId"=${patientId}::uuid FOR KEY SHARE`;
    if(!owned.length)throw new ForbiddenException('DEPENDENT_NOT_OWNED');
   }
   const slot=await lockSlot(tx,dto.slotId,dto.doctorUserId,dto.providerId,dto.specialtyId);
   const id=randomUUID();
   await tx.appointment.create({data:{id,patientId,dependentId,doctorProfileId:slot.doctorProfileId,providerId:slot.providerId,specialtyId:dto.specialtyId,slotId:slot.id,scheduledFor:slot.startsAt,durationMinutes:(slot.endsAt.getTime()-slot.startsAt.getTime())/60000,reason,createdByUserId:userId},select:{id:true}});
   await bookSlot(tx,slot.id);
   await tx.idempotencyKey.create({data:{userId,key,requestHash:hash,appointmentId:id},select:{id:true}});
   await tx.personalTask.create({data:{id,patientId,kind:'APPOINTMENT',title:'موعد طبي',dueAt:reminderTime(slot)},select:{id:true}});
   await alert(tx,userId,'created',id);
   return {appointment:await appointment(tx,patientId,id)};
  });
 }
 async list(userId:string,q:AppointmentQuery={}){
  return this.patients.scoped(userId,async(tx,patientId)=>{
   await verifyDependent(tx,patientId,q.dependentId);
   const status=q.status??'upcoming', now=new Date(), limit=q.limit??20, after=appointmentCursor(q.cursor), asc=status==='upcoming';
   const states:Prisma.AppointmentWhereInput=status==='upcoming'?{status:'CONFIRMED',scheduledFor:{gte:now}}:status==='past'?{OR:[{status:{in:['COMPLETED','NO_SHOW']}},{status:'CONFIRMED',scheduledFor:{lt:now}}]}:{status:{in:['CANCELLED_BY_PATIENT','CANCELLED_BY_PROVIDER']}};
   const paging:Prisma.AppointmentWhereInput=after?{OR:[{scheduledFor:asc?{gt:after.date}:{lt:after.date}},{scheduledFor:after.date,id:asc?{gt:after.id}:{lt:after.id}}]}:{};
   const rows=await tx.appointment.findMany({where:{patientId,dependentId:q.dependentId,AND:[states,paging]},select:appointmentSelect,orderBy:[{scheduledFor:asc?'asc':'desc'},{id:asc?'asc':'desc'}],take:limit+1});
   const items=rows.slice(0,limit).map(serialize),last=items.at(-1);
   return {items,nextCursor:rows.length>limit&&last?Buffer.from(JSON.stringify([new Date(last.scheduledFor).toISOString(),last.id])).toString('base64url'):null};
  });
 }
 async cancel(userId:string,id:string,reason?:string|null){
  return this.patients.scoped(userId,async(tx,patientId)=>{
   await lockBookingPatient(tx,patientId,userId);
   const a=await lockAppointment(tx,patientId,id);
   await releaseSlot(tx,a.slotId);
   await tx.appointment.update({where:{id},data:{status:'CANCELLED_BY_PATIENT',cancelledAt:new Date(),cancelReason:reason??null,version:{increment:1}},select:{id:true}});
   await tx.personalTask.updateMany({where:{id,patientId},data:{completedAt:new Date()}});
   await alert(tx,userId,'cancelled',id);
   return {appointment:await appointment(tx,patientId,id)};
  });
 }
 async reschedule(userId:string,id:string,slotId:string){
  return this.patients.scoped(userId,async(tx,patientId)=>{
   await lockBookingPatient(tx,patientId,userId);
   const a=await lockAppointment(tx,patientId,id);
   if(!a.specialtyId)throw new ConflictException('SLOT_SPECIALTY_MISMATCH');
   const slot=await lockSlot(tx,slotId,a.doctorUserId,a.providerId,a.specialtyId);
   await releaseSlot(tx,a.slotId);
   await tx.appointment.update({where:{id},data:{slotId:slot.id,scheduledFor:slot.startsAt,durationMinutes:(slot.endsAt.getTime()-slot.startsAt.getTime())/60000,version:{increment:1}},select:{id:true}});
   await bookSlot(tx,slot.id);
   await tx.personalTask.deleteMany({where:{id,patientId}});
   await tx.personalTask.create({data:{id,patientId,kind:'APPOINTMENT',title:'موعد طبي',dueAt:reminderTime(slot)},select:{id:true}});
   await alert(tx,userId,'rescheduled',id);
   return {appointment:await appointment(tx,patientId,id)};
  });
 }
 async home(userId:string){
  return this.patients.scoped(userId,async(tx,patientId)=>{
   const now=new Date(),where={patientId,status:'CONFIRMED' as const,scheduledFor:{gte:now}};
   const [next,documentsReadyForReview,unreadNotifications,upcomingAppointments,providers,specialties]=await Promise.all([
    tx.appointment.findFirst({where,select:appointmentSelect,orderBy:[{scheduledFor:'asc'},{id:'asc'}]}),
    tx.document.count({where:{patientId,status:'REVIEW'}}),tx.notification.count({where:{userId,audience:'USER',readAt:null}}),
    tx.appointment.count({where}),this.directory.providers({limit:3},tx),this.directory.specialties(undefined,tx,6)]);
   return {nextAppointment:next?serialize(next):null,counts:{documentsReadyForReview,unreadNotifications,upcomingAppointments},providers:providers.items,specialties:specialties.items};
  });
 }
}
@Controller('me')
@UseGuards(OidcGuard)
export class AppointmentController{
 constructor(private readonly accounts:Accounts,private readonly service:AppointmentService){}
 @Post('appointments') async create(@CurrentIdentity() identity:Identity,@Headers('idempotency-key') key:unknown,@Body() dto:BookingInput){const user=await this.accounts.current(identity);requireActivated(user);return this.service.create(user.id,key,dto);}
 @Get('appointments') async list(@CurrentIdentity() identity:Identity,@Query() q:AppointmentQuery){const user=await this.accounts.current(identity);return this.service.list(user.id,q);}
 @Post('appointments/:id/cancel') @HttpCode(200) async cancel(@CurrentIdentity() identity:Identity,@Param('id',ParseUUIDPipe) id:string,@Body() dto:CancelInput){const user=await this.accounts.current(identity);requireActivated(user);return this.service.cancel(user.id,id,dto.reason);}
 @Post('appointments/:id/reschedule') @HttpCode(200) async reschedule(@CurrentIdentity() identity:Identity,@Param('id',ParseUUIDPipe) id:string,@Body() dto:RescheduleInput){const user=await this.accounts.current(identity);requireActivated(user);return this.service.reschedule(user.id,id,dto.slotId);}
 @Get('home') async home(@CurrentIdentity() identity:Identity){const user=await this.accounts.current(identity);return this.service.home(user.id);}
}
