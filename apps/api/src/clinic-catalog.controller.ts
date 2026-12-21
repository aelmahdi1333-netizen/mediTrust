import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min } from 'class-validator';
import { Accounts, CurrentIdentity, OidcGuard, requireMfa, type Identity } from './auth.js';
import { Db } from './db.js';
import type { Prisma } from './generated/prisma/client.js';

const trim = ({value}: {value:unknown}) => typeof value==='string'?value.trim():value;
class Names {
  @Transform(trim) @IsString() @Length(1,120) @Matches(/^[^\p{C}]+$/u) nameAr!:string;
  @Transform(trim) @IsString() @Length(1,120) @Matches(/^[^\p{C}]+$/u) nameEn!:string;
}
class TenantDto extends Names {
  @IsUUID() companyId!:string;
  @IsBoolean() publicBooking!:boolean;
}
class BranchDto extends Names {
  @IsString() @MaxLength(80) timezone!:string;
  @IsOptional() @IsString() @Matches(/^\+?[0-9() -]{3,30}$/) hotline?:string;
  @IsOptional() @IsString() @MaxLength(400) @Matches(/^https:\/\/[^\s]+$/i) logoUrl?:string;
}
class SpecialtyDto extends Names {
  @IsUUID() branchId!:string;
}
class DoctorDto extends Names {
  @IsUUID() doctorUserId!:string;
  @IsOptional() @IsString() @MaxLength(1500) bioAr?:string;
  @IsOptional() @IsString() @MaxLength(1500) bioEn?:string;
  @IsOptional() @IsString() @MaxLength(400) @Matches(/^https:\/\/[^\s]+$/i) photoUrl?:string;
}
class ScheduleDto {
  @IsUUID() doctorId!:string;
  @IsUUID() specialtyId!:string;
  @IsInt() @Min(1) @Max(7) weekday!:number;
  @IsInt() @Min(0) @Max(1439) startMinute!:number;
  @IsInt() @Min(1) @Max(1440) endMinute!:number;
  @IsInt() @Min(1) @Max(720) slotMinutes!:number;
  @IsOptional() @IsString() @Matches(/^\d{1,10}(\.\d{1,2})?$/) fee?:string;
  @IsOptional() @IsString() @Matches(/^[A-Z]{3}$/) currency?:string;
}
class VisibilityDto { @IsBoolean() publicBooking!:boolean; }
class AccessDto {
  @IsUUID() userId!:string;
  @IsBoolean() active!:boolean;
}

@Controller('operations/clinics')
@UseGuards(OidcGuard)
export class ClinicCatalogController {
  constructor(private readonly accounts:Accounts,private readonly db:Db){}
  private async operator<T>(identity:Identity,work:(tx:Prisma.TransactionClient,actor:string)=>Promise<T>) {
    const actor=await this.accounts.current(identity);
    if(actor.platformRole!=='OPERATOR')throw new ForbiddenException();
    requireMfa(identity,true);
    return this.db.$transaction(async tx=>{
      const [allowed]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${actor.id}::uuid AND "platformRole"='OPERATOR' AND "disabledAt" IS NULL FOR SHARE`;
      if(!allowed)throw new ForbiddenException();
      await tx.$queryRaw`SELECT set_config('medical.clinic_operator',${actor.id},true)`;
      return work(tx,actor.id);
    });
  }
  private async activeTenant(tx:Prisma.TransactionClient,tenantId:string) {
    if(!await tx.clinicTenant.findFirst({where:{id:tenantId,active:true,company:{type:'HOSPITAL',status:'ACTIVE'}},select:{id:true}}))throw new NotFoundException('Clinic unavailable');
  }
  private async audit(tx:Prisma.TransactionClient,actorId:string,resourceId:string,action:string) {
    await tx.auditEvent.create({data:{actorId,resourceId,action}});
  }
  @Get()
  catalog(@CurrentIdentity() identity:Identity) {
    return this.operator(identity,async tx=>tx.clinicTenant.findMany({orderBy:{nameEn:'asc'},take:100,include:{branches:{include:{specialties:true}},doctors:{include:{schedules:true}},sponsors:true,access:true}}));
  }
  @Get('hospitals')
  hospitals(@CurrentIdentity() identity:Identity) {
    return this.operator(identity,async tx=>tx.company.findMany({where:{type:'HOSPITAL',status:'ACTIVE',clinicTenant:null},select:{id:true,name:true},orderBy:{name:'asc'},take:100}));
  }
  @Post()
  createTenant(@CurrentIdentity() identity:Identity,@Body() input:TenantDto) {
    return this.operator(identity,async(tx,actor)=>{
      await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtextextended(${'clinic-company:'+input.companyId},0))) AS l`;
      if(!await tx.company.findFirst({where:{id:input.companyId,type:'HOSPITAL',status:'ACTIVE'},select:{id:true}}))throw new NotFoundException('Active hospital required');
      if(await tx.clinicTenant.findUnique({where:{companyId:input.companyId},select:{id:true}}))throw new ConflictException('Hospital already has a clinic catalog');
      const row=await tx.clinicTenant.create({data:input});
      await this.audit(tx,actor,row.id,'clinic.tenant.created');return row;
    });
  }
  @Post(':tenantId/visibility')
  visibility(@CurrentIdentity() identity:Identity,@Param('tenantId',ParseUUIDPipe) tenantId:string,@Body() input:VisibilityDto) {
    return this.operator(identity,async(tx,actor)=>{
      await this.activeTenant(tx,tenantId);
      const row=await tx.clinicTenant.update({where:{id:tenantId},data:{publicBooking:input.publicBooking}});
      await this.audit(tx,actor,row.id,'clinic.tenant.visibility');return row;
    });
  }
  @Post(':tenantId/branches')
  createBranch(@CurrentIdentity() identity:Identity,@Param('tenantId',ParseUUIDPipe) tenantId:string,@Body() input:BranchDto) {
    return this.operator(identity,async(tx,actor)=>{
      await this.activeTenant(tx,tenantId);
      try { new Intl.DateTimeFormat('en',{timeZone:input.timezone}); } catch {throw new BadRequestException('Invalid branch timezone');}
      const [timezone] = await tx.$queryRaw<{valid:boolean}[]>`SELECT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name=${input.timezone}) AS valid`;
      if(!timezone.valid)throw new BadRequestException('Invalid branch timezone');
      const row=await tx.branch.create({data:{tenantId,...input}});
      await this.audit(tx,actor,row.id,'clinic.branch.created');return row;
    });
  }
  @Post(':tenantId/specialties')
  createSpecialty(@CurrentIdentity() identity:Identity,@Param('tenantId',ParseUUIDPipe) tenantId:string,@Body() input:SpecialtyDto) {
    return this.operator(identity,async(tx,actor)=>{
      await this.activeTenant(tx,tenantId);
      if(!await tx.branch.findFirst({where:{id:input.branchId,tenantId,active:true},select:{id:true}}))throw new NotFoundException();
      const row=await tx.specialty.create({data:{tenantId,...input}});
      await this.audit(tx,actor,row.id,'clinic.specialty.created');return row;
    });
  }
  @Post(':tenantId/doctors')
  createDoctor(@CurrentIdentity() identity:Identity,@Param('tenantId',ParseUUIDPipe) tenantId:string,@Body() input:DoctorDto) {
    return this.operator(identity,async(tx,actor)=>{
      await this.activeTenant(tx,tenantId);
      const [allowed]=await tx.$queryRaw<{enabled:boolean}[]>`SELECT public.clinic_doctor_enabled(${tenantId}::uuid,${input.doctorUserId}::uuid) AS enabled`;
      if(!allowed.enabled)throw new BadRequestException('Doctor must have an active membership in this hospital');
      if(await tx.doctor.findFirst({where:{tenantId,doctorUserId:input.doctorUserId},select:{id:true}}))throw new ConflictException('Doctor already listed');
      const row=await tx.doctor.create({data:{tenantId,...input}});
      await this.audit(tx,actor,row.id,'clinic.doctor.created');return row;
    });
  }
  @Post(':tenantId/schedules')
  createSchedule(@CurrentIdentity() identity:Identity,@Param('tenantId',ParseUUIDPipe) tenantId:string,@Body() input:ScheduleDto) {
    return this.operator(identity,async(tx,actor)=>{
      await this.activeTenant(tx,tenantId);
      if(input.endMinute-input.startMinute<input.slotMinutes||Boolean(input.fee)!==Boolean(input.currency))throw new BadRequestException('Invalid clinic duration or fee');
      const doctor=await tx.doctor.findFirst({where:{id:input.doctorId,tenantId,active:true},select:{doctorUserId:true}});
      const specialty=await tx.specialty.findFirst({where:{id:input.specialtyId,tenantId,active:true,branch:{active:true}},select:{branch:{select:{timezone:true}}}});
      if(!doctor||!specialty)throw new NotFoundException();
      const [enabled]=await tx.$queryRaw<{enabled:boolean}[]>`SELECT public.clinic_doctor_enabled(${tenantId}::uuid,${doctor.doctorUserId}::uuid) AS enabled`;
      if(!enabled?.enabled)throw new BadRequestException('Doctor membership unavailable');
      await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtextextended(${'clinic:'+doctor.doctorUserId},0))) AS l`;
      // Different zones can change offsets seasonally; the slot exclusion constraint remains authoritative.
      const overlap=await tx.doctorClinicSchedule.findFirst({where:{doctorUserId:doctor.doctorUserId,active:true,weekday:input.weekday,startMinute:{lt:input.endMinute},endMinute:{gt:input.startMinute},specialty:{branch:{timezone:specialty.branch.timezone}}},select:{id:true}});
      if(overlap)throw new ConflictException('Overlapping weekly clinic schedule');
      const row=await tx.doctorClinicSchedule.create({data:{tenantId,doctorUserId:doctor.doctorUserId,...input}});
      await this.audit(tx,actor,row.id,'clinic.schedule.created');return row;
    });
  }
  @Post(':tenantId/sponsors')
  createSponsor(@CurrentIdentity() identity:Identity,@Param('tenantId',ParseUUIDPipe) tenantId:string,@Body() input:Names) {
    return this.operator(identity,async(tx,actor)=>{
      await this.activeTenant(tx,tenantId);
      const row=await tx.clinicSponsor.create({data:{tenantId,...input}});
      await this.audit(tx,actor,row.id,'clinic.sponsor.created');return row;
    });
  }
  @Post(':tenantId/access')
  access(@CurrentIdentity() identity:Identity,@Param('tenantId',ParseUUIDPipe) tenantId:string,@Body() input:AccessDto) {
    return this.operator(identity,async(tx,actor)=>{
      await this.activeTenant(tx,tenantId);
      if(!await tx.user.findFirst({where:{id:input.userId,disabledAt:null},select:{id:true}}))throw new NotFoundException();
      const row=await tx.clinicTenantAccess.upsert({where:{tenantId_userId:{tenantId,userId:input.userId}},create:{tenantId,...input},update:{active:input.active}});
      await this.audit(tx,actor,tenantId,input.active?'clinic.access.granted':'clinic.access.revoked');return row;
    });
  }
}
