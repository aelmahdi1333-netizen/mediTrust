import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsOptional, IsString, IsUUID, Length, Matches, MaxLength } from 'class-validator';
import { Accounts, CurrentIdentity, OidcGuard, requireMfa, type Identity } from './auth.js';
import { BookingEngine, type BookingDetails } from './booking-engine.js';
import { selectedPatient } from './booking-patient.js';

const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;
class SlotRange {
  @IsUUID() specialtyId!: string;
  @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) from!: string;
  @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) to!: string;
}
class HoldDto { @IsUUID() slotId!: string; }
class ConfirmDto implements BookingDetails {
  @IsUUID() holdId!: string;
  @IsIn(['FIRST_VISIT','FOLLOW_UP']) visitType!: BookingDetails['visitType'];
  @Transform(trim) @IsString() @Length(1,80) @Matches(/^[^\p{C}]+$/u) firstName!: string;
  @Transform(trim) @IsString() @Length(1,80) @Matches(/^[^\p{C}]+$/u) lastName!: string;
  @IsIn(['FEMALE','MALE','OTHER','UNDISCLOSED']) gender!: string;
  @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) dateOfBirth!: string;
  @Transform(trim) @IsString() @Matches(/^\+?[0-9]{7,15}$/) contactMobile!: string;
  @IsOptional() @IsEmail() @MaxLength(254) contactEmail?: string;
  @IsOptional() @IsUUID() sponsorId?: string;
}

@Controller('clinics')
@UseGuards(OidcGuard)
export class BookingController {
  constructor(private readonly accounts: Accounts, private readonly engine: BookingEngine) {}
  private async user(identity: Identity) { return (await this.accounts.current(identity)).id; }

  @Get('branches')
  async branches(@CurrentIdentity() identity: Identity) { return this.engine.branches(await this.user(identity)); }

  @Get('doctor-access')
  async doctorAccess(@CurrentIdentity() identity: Identity) { return this.engine.doctorAccess(await this.user(identity)); }

  @Get('doctor-appointments')
  async doctorAppointments(@CurrentIdentity() identity: Identity) {
    requireMfa(identity, true);
    return this.engine.doctorAppointments(await this.user(identity));
  }

  @Get('my-appointments')
  async allAppointments(@CurrentIdentity() identity: Identity,@Headers('x-patient-profile') profile:unknown) {
    return this.engine.allAppointments(await this.user(identity),selectedPatient(profile));
  }

  @Get(':tenantId/branches/:branchId/specialties')
  async specialties(@CurrentIdentity() identity: Identity, @Param('tenantId',ParseUUIDPipe) tenant: string, @Param('branchId',ParseUUIDPipe) branch: string) {
    return this.engine.specialties(await this.user(identity), tenant, branch);
  }
  @Get(':tenantId/specialties/:specialtyId/doctors')
  async doctors(@CurrentIdentity() identity: Identity, @Param('tenantId',ParseUUIDPipe) tenant: string, @Param('specialtyId',ParseUUIDPipe) specialty: string) {
    return this.engine.doctors(await this.user(identity), tenant, specialty);
  }
  @Get(':tenantId/sponsors')
  async sponsors(@CurrentIdentity() identity: Identity, @Param('tenantId',ParseUUIDPipe) tenant: string) { return this.engine.sponsors(await this.user(identity),tenant); }
  @Get(':tenantId/doctors/:doctorId/slots')
  async slots(@CurrentIdentity() identity: Identity, @Param('tenantId',ParseUUIDPipe) tenant: string, @Param('doctorId',ParseUUIDPipe) doctor: string, @Query() range: SlotRange) {
    return this.engine.slots(await this.user(identity),tenant,doctor,range.specialtyId,range.from,range.to);
  }
  @Post(':tenantId/holds')
  async hold(@CurrentIdentity() identity: Identity, @Param('tenantId',ParseUUIDPipe) tenant: string, @Body() input: HoldDto) {
    return this.engine.hold(await this.user(identity),tenant,input.slotId);
  }
  @Post(':tenantId/appointments')
  async confirm(@CurrentIdentity() identity: Identity, @Param('tenantId',ParseUUIDPipe) tenant: string, @Headers('x-patient-profile') profile: unknown, @Body() input: ConfirmDto) {
    return this.engine.confirm(await this.user(identity),tenant,input.holdId,selectedPatient(profile),input);
  }
  @Get(':tenantId/appointments')
  async appointments(@CurrentIdentity() identity: Identity, @Param('tenantId',ParseUUIDPipe) tenant: string, @Headers('x-patient-profile') profile: unknown) {
    return this.engine.appointments(await this.user(identity),tenant,selectedPatient(profile));
  }
  @Post(':tenantId/appointments/:id/cancel')
  async cancel(@CurrentIdentity() identity: Identity, @Param('tenantId',ParseUUIDPipe) tenant: string, @Param('id',ParseUUIDPipe) id: string, @Headers('x-patient-profile') profile: unknown) {
    return this.engine.cancel(await this.user(identity),tenant,id,selectedPatient(profile));
  }
  @Post(':tenantId/appointments/:id/reschedule')
  async reschedule(@CurrentIdentity() identity: Identity, @Param('tenantId',ParseUUIDPipe) tenant: string, @Param('id',ParseUUIDPipe) id: string, @Headers('x-patient-profile') profile: unknown, @Body() input: ConfirmDto) {
    return this.engine.reschedule(await this.user(identity),tenant,id,selectedPatient(profile),input.holdId,input);
  }
  @Post(':tenantId/appointments/:id/doctor-confirm')
  async doctorConfirm(@CurrentIdentity() identity: Identity, @Param('tenantId',ParseUUIDPipe) tenant: string, @Param('id',ParseUUIDPipe) id: string) {
    requireMfa(identity, true);
    return this.engine.doctorConfirm(await this.user(identity),tenant,id);
  }
}

