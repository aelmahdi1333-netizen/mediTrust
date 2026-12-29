import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Headers, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Query, StreamableFile, UseGuards } from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { randomUUID } from 'node:crypto';
import { Accounts, CurrentIdentity, OidcGuard, requireActivated, requireMfa, type Identity } from './auth.js';
import { Db } from './db.js';
import { cairoDate, cairoTimestamp } from './cairo-time.js';
import { Prisma } from './generated/prisma/client.js';
import { PrivateImages, safeImage, sha256 } from './storage.js';

const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;
const providerTypes = ['HOSPITAL','CLINIC','LAB','RADIOLOGY'] as const;
type ProviderType = typeof providerTypes[number];
type Provider = {id:string; companyId:string; name:string; type:ProviderType; area:string; addressLine:string; city:string; phone:string|null; emergencyPhone:string|null; open24Hours:boolean; photoPath:string|null; specialtyIds:string[]};
type Specialty = {id:string; nameAr:string; nameEn:string; doctorCount:number};
type DoctorSummary = {doctorUserId:string; name:string; title:string|null; specialtyId:string|null; specialtyNameAr:string|null; specialtyNameEn:string|null; providerId:string; providerName:string; photoPath:string|null; nextAvailableAt:Date|null};
type DoctorRow = DoctorSummary & {bioAr:string|null; bioEn:string|null; languages:string[]; qualifications:string|null; yearsOfExperience:number|null};
type Q = Db | Prisma.TransactionClient;
const visibleProvider = Prisma.sql`p.active AND c.status = 'ACTIVE'`;
const visibleDoctor = Prisma.sql`d.active AND u."disabledAt" IS NULL AND ${visibleProvider} AND EXISTS (
 SELECT 1 FROM "Membership" m WHERE m."userId"=d."userId" AND m."companyId"=p."companyId" AND m.role='DOCTOR' AND m."endedAt" IS NULL
) AND sp.active AND EXISTS (SELECT 1 FROM "ProviderSpecialty" ps WHERE ps."providerId"=p.id AND ps."specialtyId"=d."specialtyId")`;
const escaped = (v:string) => '%' + v.replace(/[\\%_]/g, '\\$&') + '%';
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function decodeCursor(value:string | undefined, count:number):string[]|null {
 if (!value) return null;
 try {
  const a:unknown=JSON.parse(Buffer.from(value,'base64url').toString('utf8'));
  if (!Array.isArray(a) || a.length!==count || !a.every(v=>typeof v==='string'&&v.length<=300) || !a.slice(1).every(v=>uuidPattern.test(v))) throw Error();
  return a as string[];
 } catch { throw new BadRequestException('Invalid cursor'); }
}
const cursor = (values:string[])=>Buffer.from(JSON.stringify(values)).toString('base64url');
class PageQuery {
 @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(50) limit?:number;
 @IsOptional() @IsString() @MaxLength(1400) cursor?:string;
}
class ProviderQuery extends PageQuery {
 @IsOptional() @Transform(trim) @IsString() @MaxLength(120) q?:string;
 @IsOptional() @Transform(trim) @IsString() @MaxLength(120) area?:string;
 @IsOptional() @IsIn(providerTypes) type?:ProviderType;
 @IsOptional() @IsUUID() specialtyId?:string;
}
class DoctorQuery extends PageQuery {
 @IsOptional() @Transform(trim) @IsString() @MaxLength(120) q?:string;
 @IsOptional() @IsUUID() specialtyId?:string;
 @IsOptional() @IsUUID() providerId?:string;
}
class ProviderInput {
 @IsUUID() companyId!:string;
 @Transform(trim) @IsString() @MinLength(1) @MaxLength(160) name!:string;
 @IsIn(providerTypes) type!:ProviderType;
 @Transform(trim) @IsString() @MinLength(1) @MaxLength(120) area!:string;
 @Transform(trim) @IsString() @MinLength(1) @MaxLength(300) addressLine!:string;
 @Transform(trim) @IsString() @MinLength(1) @MaxLength(120) city!:string;
 @IsOptional() @Transform(trim) @IsString() @MaxLength(40) phone?:string|null;
 @IsOptional() @Transform(trim) @IsString() @MaxLength(40) emergencyPhone?:string|null;
 @IsBoolean() open24Hours!:boolean;
 @IsBoolean() active!:boolean;
 @IsArray() @ArrayUnique() @ArrayMaxSize(100) @IsUUID('all',{each:true}) specialtyIds!:string[];
}
class SpecialtyInput {
 @Transform(trim) @IsString() @MinLength(1) @MaxLength(60) code!:string;
 @Transform(trim) @IsString() @MinLength(1) @MaxLength(160) nameAr!:string;
 @Transform(trim) @IsString() @MinLength(1) @MaxLength(160) nameEn!:string;
 @IsInt() @Min(0) @Max(10000) sortOrder!:number;
 @IsBoolean() active!:boolean;
}
class DoctorInput {
 @IsUUID() userId!:string;
 @IsOptional() @IsUUID() specialtyId?:string|null;
 @IsOptional() @Transform(trim) @IsString() @MaxLength(160) title?:string|null;
 @IsOptional() @Transform(trim) @IsString() @MaxLength(2000) bioAr?:string|null;
 @IsOptional() @Transform(trim) @IsString() @MaxLength(2000) bioEn?:string|null;
 @IsOptional() @Transform(trim) @IsString() @MaxLength(2000) qualifications?:string|null;
 @IsOptional() @IsInt() @Min(0) @Max(100) yearsOfExperience?:number|null;
 @IsArray() @ArrayMaxSize(20) @ArrayUnique() @IsString({each:true}) @MaxLength(60,{each:true}) languages!:string[];
 @IsBoolean() active!:boolean;
}
class DoctorCardQuery {
 @IsUUID() providerId!:string;
 @IsOptional() @IsUUID() specialtyId?:string;
}
class AvailabilityQuery extends DoctorCardQuery {
 @Matches(/^\d{4}-\d{2}-\d{2}$/) from!:string;
 @Matches(/^\d{4}-\d{2}-\d{2}$/) to!:string;
}
class SlotInput {
 @IsUUID() providerId!:string;
 @IsUUID() doctorUserId!:string;
 @IsISO8601({strict:true}) @Matches(/(?:Z|[+-]\d\d:\d\d)$/) startsAt!:string;
 @IsISO8601({strict:true}) @Matches(/(?:Z|[+-]\d\d:\d\d)$/) endsAt!:string;
}
function isoDate(value:string){const dt=new Date(value+'T00:00:00.000Z');if(!Number.isFinite(dt.getTime())||dt.toISOString().slice(0,10)!==value)throw new BadRequestException('Use valid YYYY-MM-DD');return dt;}
export function directoryDbError(error:unknown):never {
 if(error instanceof Prisma.PrismaClientKnownRequestError){
  const meta=error.meta as {code?:string;driverAdapterError?:{cause?:{originalCode?:string;kind?:string}}}|undefined;
  const code=meta?.driverAdapterError?.cause?.originalCode??meta?.code;
  const kind=meta?.driverAdapterError?.cause?.kind;
  if(error.code==='P2002'||code==='23505'||kind==='UniqueConstraintViolation')throw new ConflictException('Directory entry already exists');
  if(error.code==='P2003'||code==='22023'||code==='23503')throw new BadRequestException('Invalid directory data');
  if(code==='42501')throw new ForbiddenException();
 }
 throw error;
}
export function appointmentLimits() {
 const read=(key:string, fallback:number,max:number)=>{const raw=process.env[key];if(raw===undefined)return fallback;const n=Number(raw);if(!Number.isInteger(n)||n<0||n>max)throw new Error('Invalid '+key);return n;};
 return {leadMinutes:read('APPOINTMENT_MIN_LEAD_MINUTES',60,43200),maxDays:read('APPOINTMENT_MAX_DAYS_AHEAD',30,365),cutoffMinutes:read('APPOINTMENT_CANCEL_CUTOFF_MINUTES',120,43200)};
}
export function bookableWindow(now=new Date()) {
 const {leadMinutes,maxDays}=appointmentLimits();
 return {from:new Date(now.getTime()+leadMinutes*60000),to:new Date(now.getTime()+maxDays*86400000)};
}
function nameSql(){return Prisma.sql`COALESCE(NULLIF(u."displayName",''), 'Doctor')`;}
function doctorFields(from:Date,to:Date) {return Prisma.sql`
 d."userId" AS "doctorUserId", ${nameSql()} AS name, d.title,
 d."specialtyId", sp."nameAr" AS "specialtyNameAr", sp."nameEn" AS "specialtyNameEn",
 p.id AS "providerId", p.name AS "providerName",
 CASE WHEN d."photoObjectKey" IS NULL THEN NULL ELSE '/v1/me/doctors/'||d."userId"::text||'/photo' END AS "photoPath",
 (SELECT min(s."startsAt") FROM "AvailabilitySlot" s WHERE s."doctorProfileId"=d.id AND s."providerId"=p.id AND s.status='OPEN' AND s."startsAt">=${from} AND s."startsAt"<=${to}) AS "nextAvailableAt",
 d."bioAr",d."bioEn",d.languages,d.qualifications,d."yearsOfExperience"`;
}
const doctorFrom=Prisma.sql`FROM "DoctorProfile" d JOIN "User" u ON u.id=d."userId"
 LEFT JOIN "Specialty" sp ON sp.id=d."specialtyId"
 CROSS JOIN "Provider" p JOIN "Company" c ON c.id=p."companyId"`;
const providerFields=Prisma.sql`p.id,p."companyId",p.name,p.type::text AS type,p.area,p."addressLine",p.city,p.phone,p."emergencyPhone",p."open24Hours",
 CASE WHEN p."photoObjectKey" IS NULL THEN NULL ELSE '/v1/me/providers/'||p.id::text||'/photo' END AS "photoPath",
 ARRAY(SELECT ps."specialtyId" FROM "ProviderSpecialty" ps JOIN "Specialty" sp ON sp.id=ps."specialtyId" AND sp.active WHERE ps."providerId"=p.id ORDER BY sp."sortOrder",sp."nameAr",sp.id) AS "specialtyIds"`;
function facility(row:Provider){return {...row,address:row.addressLine,photoUrl:row.photoPath};}
function summary(row:DoctorRow) {const {bioAr,bioEn,languages,qualifications,yearsOfExperience,...rest}=row;return {...rest,nextAvailableAt:row.nextAvailableAt?cairoTimestamp(row.nextAvailableAt):null,photoUrl:row.photoPath,canBook:row.nextAvailableAt!==null};}
@Injectable()
export class ClinicDirectory {
 private readonly storage = new PrivateImages();
 constructor(private readonly db:Db) {}
 async providers(q:ProviderQuery={},tx:Q=this.db) {
  const limit=q.limit??20,after=decodeCursor(q.cursor,2);
  const rows=await tx.$queryRaw<Provider[]>`SELECT ${providerFields} FROM "Provider" p JOIN "Company" c ON c.id=p."companyId"
   WHERE ${visibleProvider}
   ${q.q?Prisma.sql`AND (p.name ILIKE ${escaped(q.q)} OR p.city ILIKE ${escaped(q.q)})`:Prisma.empty}
   ${q.area?Prisma.sql`AND lower(p.area)=lower(${q.area})`:Prisma.empty}
   ${q.type?Prisma.sql`AND p.type=${q.type}::"ProviderType"`:Prisma.empty}
   ${q.specialtyId?Prisma.sql`AND EXISTS (SELECT 1 FROM "ProviderSpecialty" ps JOIN "Specialty" sp ON sp.id=ps."specialtyId" AND sp.active WHERE ps."providerId"=p.id AND ps."specialtyId"=${q.specialtyId}::uuid)`:Prisma.empty}
   ${after?Prisma.sql`AND (p.name,p.id)>(${after[0]},${after[1]}::uuid)`:Prisma.empty}
   ORDER BY p.name,p.id LIMIT ${limit+1}`;
  const items=rows.slice(0,limit).map(facility), last=items.at(-1);
  return {items,nextCursor:rows.length>limit&&last?cursor([last.name,last.id]):null};
 }
 async specialties(providerId?:string,tx:Q=this.db,limit?:number) {
  const rows=await tx.$queryRaw<Specialty[]>`WITH counts AS (
    SELECT d."specialtyId", count(DISTINCT d.id)::int AS "doctorCount"
    FROM "DoctorProfile" d JOIN "User" u ON u.id=d."userId"
    LEFT JOIN "Specialty" sp ON sp.id=d."specialtyId"
    CROSS JOIN "Provider" p JOIN "Company" c ON c.id=p."companyId"
    WHERE ${visibleDoctor} ${providerId?Prisma.sql`AND p.id=${providerId}::uuid`:Prisma.empty}
    GROUP BY d."specialtyId"
   )
   SELECT sp.id, sp."nameAr", sp."nameEn", COALESCE(cnt."doctorCount", 0)::int AS "doctorCount"
   FROM "Specialty" sp
   LEFT JOIN counts cnt ON cnt."specialtyId" = sp.id
   WHERE sp.active
   ORDER BY sp."sortOrder", sp."nameAr", sp.id ${limit?Prisma.sql`LIMIT ${limit}`:Prisma.empty}`;
  if (providerId) return {items:rows.filter(row=>row.doctorCount>0),nextCursor:null};
  const populatedNames=new Set(rows.filter(row=>row.doctorCount>0).map(row=>row.nameAr.trim().toLowerCase()));
  const items=rows.filter(row=>row.doctorCount>0||!populatedNames.has(row.nameAr.trim().toLowerCase()));
  return {items,nextCursor:null};
 }
 async doctors(q:DoctorQuery={},tx:Q=this.db) {
  const limit=q.limit??20,after=decodeCursor(q.cursor,3),window=bookableWindow();
  const rows=await tx.$queryRaw<DoctorRow[]>`SELECT ${doctorFields(window.from,window.to)} ${doctorFrom}
   WHERE ${visibleDoctor}
   ${q.providerId?Prisma.sql`AND p.id=${q.providerId}::uuid`:Prisma.empty}
   ${q.specialtyId?Prisma.sql`AND d."specialtyId"=${q.specialtyId}::uuid`:Prisma.empty}
   ${q.q?Prisma.sql`AND (${nameSql()} ILIKE ${escaped(q.q)} OR d.title ILIKE ${escaped(q.q)})`:Prisma.empty}
   ${after?Prisma.sql`AND (${nameSql()},d."userId",p.id)>(${after[0]},${after[1]}::uuid,${after[2]}::uuid)`:Prisma.empty}
   ORDER BY name,d."userId",p.id LIMIT ${limit+1}`;
  const items=rows.slice(0,limit).map(summary),last=items.at(-1);
  return {items,nextCursor:rows.length>limit&&last?cursor([last.name,last.doctorUserId,last.providerId]):null};
 }
 private async assertActiveProvider(id:string,tx:Q=this.db){
  const found=await tx.$queryRaw<{id:string}[]>`SELECT p.id FROM "Provider" p JOIN "Company" c ON c.id=p."companyId" WHERE ${visibleProvider} AND p.id=${id}::uuid`;
  if(!found.length)throw new NotFoundException('PROVIDER_NOT_ACTIVE');
 }
 async providerSpecialties(providerId:string){return this.db.$transaction(async tx=>{await this.assertActiveProvider(providerId,tx);return this.specialties(providerId,tx);});}
 async providerDoctors(providerId:string,specialtyId:string,q:PageQuery){return this.db.$transaction(async tx=>{await this.assertActiveProvider(providerId,tx);return this.doctors({...q,providerId,specialtyId},tx);});}
 async provider(id:string) {
  return this.db.$transaction(async tx=>{
   const [provider]=await tx.$queryRaw<Provider[]>`SELECT ${providerFields} FROM "Provider" p JOIN "Company" c ON c.id=p."companyId" WHERE ${visibleProvider} AND p.id=${id}::uuid`;
   if(!provider)throw new NotFoundException('PROVIDER_NOT_ACTIVE');
   const specialties=(await this.specialties(id,tx)).items,doctors=(await this.doctors({providerId:id,limit:50},tx)).items;
   return {provider:facility(provider),specialties,doctors};
  });
 }
 async doctor(userId:string,q:DoctorCardQuery) {
  const w=bookableWindow();
  const rows=await this.db.$queryRaw<DoctorRow[]>`SELECT ${doctorFields(w.from,w.to)} ${doctorFrom}
   WHERE ${visibleDoctor} AND d."userId"=${userId}::uuid AND p.id=${q.providerId}::uuid ${q.specialtyId?Prisma.sql`AND d."specialtyId"=${q.specialtyId}::uuid`:Prisma.empty} ORDER BY p.name,p.id`;
  if(!rows.length)throw new NotFoundException('DOCTOR_NOT_FOUND');
  return {doctor:{...rows[0],nextAvailableAt:rows[0].nextAvailableAt?cairoTimestamp(rows[0].nextAvailableAt):null,photoUrl:rows[0].photoPath,canBook:rows[0].nextAvailableAt!==null,providers:rows.map(r=>({id:r.providerId,name:r.providerName}))}};
 }
 async availability(userId:string,q:AvailabilityQuery) {
  const from=isoDate(q.from),to=isoDate(q.to);
  if(to<from||to.getTime()-from.getTime()>30*86400000)throw new BadRequestException('Availability date range must be at most 31 days');
  const w=bookableWindow();
  const start=new Date(Math.max(w.from.getTime(),from.getTime()-86400000));
  const end=new Date(Math.min(w.to.getTime(),to.getTime()+86400000*2));
  // Slots are grouped by the Egyptian calendar day, not by the server's UTC day.
  const slots=await this.db.$transaction(async tx=>{
   const doctors=await tx.$queryRaw<{id:string}[]>`SELECT d.id ${doctorFrom} WHERE ${visibleDoctor} AND d."userId"=${userId}::uuid AND p.id=${q.providerId}::uuid ${q.specialtyId?Prisma.sql`AND d."specialtyId"=${q.specialtyId}::uuid`:Prisma.empty} LIMIT 1`;
   if(!doctors.length)throw new NotFoundException('DOCTOR_NOT_FOUND');
   if(end<start)return [];
   return tx.$queryRaw<{slotId:string;providerId:string;startsAt:Date;endsAt:Date}[]>`SELECT s.id AS "slotId",s."providerId",s."startsAt",s."endsAt"
     ${doctorFrom} JOIN "AvailabilitySlot" s ON s."doctorProfileId"=d.id AND s."providerId"=p.id
     WHERE ${visibleDoctor} AND d."userId"=${userId}::uuid AND p.id=${q.providerId}::uuid ${q.specialtyId?Prisma.sql`AND d."specialtyId"=${q.specialtyId}::uuid`:Prisma.empty} AND s.status='OPEN'
     AND s."startsAt">=${start} AND s."startsAt"<=${end} ORDER BY s."startsAt",s.id`;
  });
  const days=new Map<string,typeof slots>();
  for(const slot of slots){const date=cairoDate(slot.startsAt);if(date<q.from||date>q.to)continue;const day=days.get(date)??[];day.push(slot);days.set(date,day);}
  return {days:Array.from(days,([date,slots])=>({date,slots:slots.map(s=>({slotId:s.slotId,providerId:s.providerId,startsAt:cairoTimestamp(s.startsAt),endsAt:cairoTimestamp(s.endsAt)}))}))};
 }
 async photo(kind:'provider'|'doctor',id:string) {
  const rows=kind==='provider'
   ? await this.db.$queryRaw<{key:string|null}[]>`SELECT p."photoObjectKey" AS key FROM "Provider" p JOIN "Company" c ON c.id=p."companyId" WHERE ${visibleProvider} AND p.id=${id}::uuid`
   : await this.db.$queryRaw<{key:string|null}[]>`SELECT d."photoObjectKey" AS key ${doctorFrom} WHERE ${visibleDoctor} AND d."userId"=${id}::uuid LIMIT 1`;
  const key=rows[0]?.key;
  const match=key&&/^directory\/[0-9a-f-]{36}\/([a-f0-9]{64})\.jpg$/.exec(key);
  if(!key||!match)throw new NotFoundException();
  try {return new StreamableFile(await this.storage.read(key,match[1]),{type:'image/jpeg'});}
  catch {throw new NotFoundException();}
 }
}
@Controller('me')
@UseGuards(OidcGuard)
export class ClinicDirectoryController {
 constructor(private readonly accounts:Accounts,private readonly directory:ClinicDirectory) {}
 @Get('providers') async providers(@CurrentIdentity() identity:Identity,@Query() q:ProviderQuery){await this.accounts.current(identity);return this.directory.providers(q);}
 @Get('providers/:id') async provider(@CurrentIdentity() identity:Identity,@Param('id',ParseUUIDPipe) id:string){await this.accounts.current(identity);return this.directory.provider(id);}
 @Get('providers/:providerId/specialties') async providerSpecialties(@CurrentIdentity() identity:Identity,@Param('providerId',ParseUUIDPipe) providerId:string){await this.accounts.current(identity);return this.directory.providerSpecialties(providerId);}
 @Get('providers/:providerId/specialties/:specialtyId/doctors') async providerDoctors(@CurrentIdentity() identity:Identity,@Param('providerId',ParseUUIDPipe) providerId:string,@Param('specialtyId',ParseUUIDPipe) specialtyId:string,@Query() q:PageQuery){await this.accounts.current(identity);return this.directory.providerDoctors(providerId,specialtyId,q);}
 @Get('providers/:id/photo') async providerPhoto(@CurrentIdentity() identity:Identity,@Param('id',ParseUUIDPipe) id:string){await this.accounts.current(identity);return this.directory.photo('provider',id);}
 @Get('specialties') async specialties(@CurrentIdentity() identity:Identity){await this.accounts.current(identity);return this.directory.specialties();}
 @Get('doctors') async doctors(@CurrentIdentity() identity:Identity,@Query() q:DoctorQuery){await this.accounts.current(identity);return this.directory.doctors(q);}
 @Get('doctors/:id') async doctor(@CurrentIdentity() identity:Identity,@Param('id',ParseUUIDPipe) id:string,@Query() q:DoctorCardQuery){await this.accounts.current(identity);return this.directory.doctor(id,q);}
 @Get('doctors/:id/availability') async availability(@CurrentIdentity() identity:Identity,@Param('id',ParseUUIDPipe) id:string,@Query() q:AvailabilityQuery){await this.accounts.current(identity);return this.directory.availability(id,q);}
 @Get('doctors/:id/photo') async doctorPhoto(@CurrentIdentity() identity:Identity,@Param('id',ParseUUIDPipe) id:string){await this.accounts.current(identity);return this.directory.photo('doctor',id);}
}
@Controller('operations/directory')
@UseGuards(OidcGuard)
export class DirectoryOperationsController {
 private readonly storage = new PrivateImages();
 constructor(private readonly accounts:Accounts,private readonly db:Db) {}
 private async photo(identity:Identity,kind:'provider'|'doctor',id:string,contentType:unknown,body:unknown){
  const actor=await this.accounts.current(identity);requireActivated(actor);
  if(actor.platformRole!=='OPERATOR')throw new ForbiddenException();
  requireMfa(identity,true);
  const found=kind==='provider'?await this.db.provider.findUnique({where:{id},select:{id:true}}):await this.db.doctorProfile.findUnique({where:{id},select:{id:true}});
  if(!found)throw new NotFoundException();
  const bytes=await safeImage(body,contentType), key='directory/'+id+'/'+sha256(bytes)+'.jpg';
  await this.storage.save(key,bytes);
  await this.db.$queryRaw`SELECT medical_set_directory_photo(${actor.id}::uuid,${id}::uuid,${kind},${key})`;
  return {id};
 }
 @Post('slots') async createSlot(@CurrentIdentity() identity:Identity,@Body() dto:SlotInput){
  const actor=await this.accounts.current(identity);requireActivated(actor);requireMfa(identity,true);
  const starts=new Date(dto.startsAt),ends=new Date(dto.endsAt),w=bookableWindow();
  const durationMs=ends.getTime()-starts.getTime();
  if(!Number.isFinite(starts.getTime())||!Number.isFinite(ends.getTime())||starts<w.from||starts>w.to||durationMs<=0||durationMs%60000!==0||durationMs>8*60*60000)throw new BadRequestException('Invalid slot time or booking window');
  try {const [row]=await this.db.$queryRaw<{id:string}[]>`SELECT medical_create_availability_slot(${actor.id}::uuid,${randomUUID()}::uuid,${dto.doctorUserId}::uuid,${dto.providerId}::uuid,${starts},${ends}) AS id`;return {id:row.id};}
  catch(error){directoryDbError(error);}
 }
 @Post('providers/:id/photo') uploadProviderPhoto(@CurrentIdentity() i:Identity,@Param('id',ParseUUIDPipe) id:string,@Headers('content-type') type:unknown,@Body() body:unknown){return this.photo(i,'provider',id,type,body);}
 @Post('doctors/:id/photo') uploadDoctorPhoto(@CurrentIdentity() i:Identity,@Param('id',ParseUUIDPipe) id:string,@Headers('content-type') type:unknown,@Body() body:unknown){return this.photo(i,'doctor',id,type,body);}
 private async write(identity:Identity,kind:'provider'|'specialty'|'doctor',id:string,data:object){
  const actor=await this.accounts.current(identity);requireActivated(actor);
  if(actor.platformRole!=='OPERATOR')throw new ForbiddenException();
  requireMfa(identity,true);
  const existing=kind==='provider'?await this.db.provider.findUnique({where:{companyId:(data as ProviderInput).companyId},select:{id:true}}):kind==='specialty'?await this.db.specialty.findUnique({where:{code:(data as SpecialtyInput).code},select:{id:true}}):await this.db.doctorProfile.findUnique({where:{userId:(data as DoctorInput).userId},select:{id:true}});
  if(existing&&existing.id!==id)throw new ConflictException('Directory entry already exists');
  const fn=kind==='provider'?Prisma.sql`medical_write_provider(${actor.id}::uuid,${id}::uuid,${JSON.stringify(data)}::jsonb)`:kind==='specialty'?Prisma.sql`medical_write_specialty(${actor.id}::uuid,${id}::uuid,${JSON.stringify(data)}::jsonb)`:Prisma.sql`medical_write_doctor_profile(${actor.id}::uuid,${id}::uuid,${JSON.stringify(data)}::jsonb)`;
  try { const rows=await this.db.$queryRaw<{id:string}[]>`SELECT ${fn} AS id`; return {id:rows[0].id}; }
  catch(error) { directoryDbError(error); }
 }
 @Post('providers') createProvider(@CurrentIdentity() i:Identity,@Body() dto:ProviderInput){return this.write(i,'provider',randomUUID(),dto);}
 @Post('providers/:id') editProvider(@CurrentIdentity() i:Identity,@Param('id',ParseUUIDPipe) id:string,@Body() dto:ProviderInput){return this.write(i,'provider',id,dto);}
 @Post('specialties') createSpecialty(@CurrentIdentity() i:Identity,@Body() dto:SpecialtyInput){return this.write(i,'specialty',randomUUID(),dto);}
 @Post('specialties/:id') editSpecialty(@CurrentIdentity() i:Identity,@Param('id',ParseUUIDPipe) id:string,@Body() dto:SpecialtyInput){return this.write(i,'specialty',id,dto);}
 @Post('doctors') createDoctor(@CurrentIdentity() i:Identity,@Body() dto:DoctorInput){return this.write(i,'doctor',randomUUID(),dto);}
 @Post('doctors/:id') editDoctor(@CurrentIdentity() i:Identity,@Param('id',ParseUUIDPipe) id:string,@Body() dto:DoctorInput){return this.write(i,'doctor',id,dto);}
}
