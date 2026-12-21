import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Db } from './db.js';
import { Prisma, type ClinicVisitType } from './generated/prisma/client.js';
import { resolvePatient } from './booking-patient.js';
import { createUserNotification } from './v2-helpers.js';
import { clinicDateRange, generateClinicSlots } from './slot-generation.js';

function clinicLocal(value: Date, timezone: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23' }).formatToParts(value).map(part=>[part.type,part.value]));
  return { localDate: p.year+'-'+p.month+'-'+p.day, localTime: p.hour+':'+p.minute };
}
type Tx = Prisma.TransactionClient;
type LockedSlot = { id: string; doctorUserId: string; startAt: Date; endAt: Date; fee: string | null; currency: string | null; future: boolean };
type Hold = { id: string; slotId: string; ownerUserId: string; expiresAt: Date; status: string; valid: boolean };
export type BookingDetails = { visitType: ClinicVisitType; firstName: string; lastName: string; gender: string; dateOfBirth: string;
  contactMobile: string; contactEmail?: string; sponsorId?: string };

export function holdMinutes(value = process.env.APPOINTMENT_HOLD_MINUTES ?? '5') {
  const minutes = Number(value);
  if (!/^\d+$/.test(value) || !Number.isInteger(minutes) || minutes < 1 || minutes > 30) throw new Error('APPOINTMENT_HOLD_MINUTES must be 1 to 30');
  return minutes;
}

function birthDate(value: string) {
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== value ||
      date.getUTCFullYear() < 1900 || date > new Date()) throw new BadRequestException('Invalid date of birth');
  return date;
}

async function lockSlot(tx: Tx, tenantId: string, slotId: string) {
  const [slot] = await tx.$queryRaw<LockedSlot[]>`SELECT s.id, s."doctorUserId", s."startAt", s."endAt", c.fee::text, c.currency,
      s."startAt" > clock_timestamp() AS future
    FROM "AppointmentSlot" s JOIN "DoctorClinicSchedule" c ON c.id=s."scheduleId"
      JOIN "Doctor" d ON d.id=s."doctorId" JOIN "Specialty" p ON p.id=c."specialtyId" JOIN "Branch" b ON b.id=p."branchId"
    WHERE s.id=${slotId}::uuid AND s."tenantId"=${tenantId}::uuid AND s.active AND c.active AND d.active AND p.active AND b.active
      AND public.clinic_doctor_enabled(s."tenantId",s."doctorUserId") FOR UPDATE OF s`;
  if (!slot) throw new NotFoundException('Slot unavailable');
  if (!slot.future) throw new ConflictException('Slot is in the past');
  return slot;
}

async function occupied(tx: Tx, slotId: string) {
  const [row] = await tx.$queryRaw<{ occupied: boolean }[]>`SELECT EXISTS(SELECT 1 FROM "Appointment" WHERE "slotId"=${slotId}::uuid AND status IN ('PENDING','CONFIRMED','CHECKED_IN')) AS occupied`;
  return row.occupied;
}

export async function acquireBookingHold(tx: Tx, tenantId: string, userId: string, slotId: string, duration = holdMinutes()) {
  const slot = await lockSlot(tx, tenantId, slotId);
  if (await occupied(tx, slot.id)) throw new ConflictException('Slot already booked');
  await tx.$executeRaw`UPDATE "AppointmentHold" SET status='EXPIRED' WHERE "slotId"=${slot.id}::uuid AND status='ACTIVE' AND "expiresAt"<=clock_timestamp()`;
  const [existing] = await tx.$queryRaw<Hold[]>`SELECT id, "slotId", "ownerUserId", "expiresAt", status, "expiresAt">clock_timestamp() AS valid FROM "AppointmentHold" WHERE "slotId"=${slot.id}::uuid AND status='ACTIVE'`;
  if (existing?.valid) {
    if (existing.ownerUserId !== userId) throw new ConflictException('Slot temporarily held');
    return { id: existing.id, slotId: existing.slotId, expiresAt: existing.expiresAt };
  }
  if (existing) await tx.$executeRaw`UPDATE "AppointmentHold" SET status='EXPIRED' WHERE id=${existing.id}::uuid`;
  const [hold] = await tx.$queryRaw<{ id: string; slotId: string; expiresAt: Date }[]>`INSERT INTO "AppointmentHold"
    (id,"tenantId","slotId","ownerUserId","expiresAt","createdAt") VALUES (${randomUUID()}::uuid,${tenantId}::uuid,${slot.id}::uuid,${userId}::uuid,
      LEAST(clock_timestamp()+${duration}*interval '1 minute',${slot.startAt.toISOString()}::timestamptz),clock_timestamp()) RETURNING id,"slotId","expiresAt"`;
  return hold;
}

const bookingFields = { id: true, tenantId: true, slotId: true, patientId: true, dependentId: true, doctorUserId: true, startAt: true, endAt: true,
  visitType: true, status: true, fee: true, currency: true, sponsorId: true } as const;

export async function confirmBooking(tx: Tx, tenantId: string, userId: string, patientId: string, dependentId: string | null, holdId: string, details: BookingDetails) {
  const [hold] = await tx.$queryRaw<Hold[]>`SELECT id,"slotId","ownerUserId","expiresAt",status,"expiresAt">clock_timestamp() AS valid FROM "AppointmentHold" WHERE id=${holdId}::uuid AND "tenantId"=${tenantId}::uuid AND "ownerUserId"=${userId}::uuid`;
  if (!hold) throw new NotFoundException();
  const replay = await tx.appointment.findUnique({ where: { holdId }, select: bookingFields });
  if (replay) {
    if (replay.patientId !== patientId || replay.dependentId !== dependentId) throw new ConflictException('Hold already used by another profile');
    return replay;
  }
  const slot = await lockSlot(tx, tenantId, hold.slotId);
  const [current] = await tx.$queryRaw<Hold[]>`SELECT id,"slotId","ownerUserId","expiresAt",status,"expiresAt">clock_timestamp() AS valid FROM "AppointmentHold" WHERE id=${holdId}::uuid FOR UPDATE`;
  const confirmed = await tx.appointment.findUnique({ where: { holdId }, select: bookingFields });
  if (confirmed) {
    if (confirmed.patientId !== patientId || confirmed.dependentId !== dependentId) throw new ConflictException('Hold already used by another profile');
    return confirmed;
  }
  if (!current?.valid || current.status !== 'ACTIVE' || current.ownerUserId !== userId || await occupied(tx, slot.id)) throw new ConflictException('Hold expired or slot unavailable');
  if (details.sponsorId && !await tx.clinicSponsor.findFirst({ where: { id: details.sponsorId, tenantId, active: true }, select: { id: true } })) {
    throw new BadRequestException('Sponsor unavailable');
  }
  const row = await tx.appointment.create({ data: { tenantId, slotId: slot.id, doctorUserId: slot.doctorUserId, startAt: slot.startAt,
    endAt: slot.endAt, patientId, dependentId, bookedByUserId: userId, holdId, visitType: details.visitType, firstName: details.firstName,
    lastName: details.lastName, gender: details.gender, dateOfBirth: birthDate(details.dateOfBirth), contactMobile: details.contactMobile,
    contactEmail: details.contactEmail, requestChannel: 'PORTAL', sponsorId: details.sponsorId, fee: slot.fee, currency: slot.currency }, select: bookingFields });
  await tx.appointmentHold.update({ where: { id: holdId }, data: { status: 'CONSUMED' }, select: { id: true } });
  await createUserNotification(tx, userId, 'SYSTEM', 'Appointment requested', 'Open mediTrust to review your appointment.');
  return row;
}

@Injectable()
export class BookingEngine {
  constructor(private readonly db: Db) {}

  async scope<T>(userId: string, tenantId: string, action: (tx: Tx) => Promise<T>, doctor = false, historyProfile?: string | null) {
    return this.db.$transaction(async tx => {
      const patient = await resolvePatient(tx, userId, historyProfile ?? undefined);
      const tenant = await tx.clinicTenant.findFirst({ where: { id: tenantId, active: true, company: { status: 'ACTIVE', type: 'HOSPITAL' }, OR: doctor
        ? [{ doctors: { some: { doctorUserId: userId, active: true } } }]
        : [{ publicBooking: true }, { access: { some: { userId, active: true } } }] }, select: { id: true } });
      if (!tenant) {
        const owned = historyProfile !== undefined && !doctor && (await tx.$queryRaw<{id:string}[]>`SELECT id FROM public.clinic_owned_tenants(${patient.id}::uuid,${userId}::uuid,${patient.dependentId}::uuid) WHERE id=${tenantId}::uuid`).length > 0;
        if(!owned) throw new NotFoundException('Clinic unavailable');
      }
      if (doctor) {
        const [enabled] = await tx.$queryRaw<{ enabled: boolean }[]>`SELECT public.clinic_doctor_enabled(${tenantId}::uuid,${userId}::uuid) AS enabled`;
        if (!enabled.enabled) throw new ForbiddenException();
      }
      await tx.$queryRaw`SELECT set_config('medical.booking_tenant',${tenantId},true)`;
      await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
      return action(tx);
    }, { timeout: 20_000 });
  }

  branches(userId: string) {
    return this.db.$transaction(async tx => {
      await resolvePatient(tx, userId);
      const branches = await tx.branch.findMany({ where: { active: true, tenant: { active: true, company: { status: 'ACTIVE', type: 'HOSPITAL' }, OR: [{ publicBooking: true }, { access: { some: { userId, active: true } } }] } },
        select: { id: true, tenantId: true, nameAr: true, nameEn: true, logoUrl: true, hotline: true, themeKey: true, timezone: true }, orderBy: { nameEn: 'asc' } });
      return branches.map(branch=>({...branch, clinicToday: clinicLocal(new Date(),branch.timezone).localDate}));
    });
  }

  specialties(userId: string, tenantId: string, branchId: string) {
    return this.scope(userId, tenantId, tx => tx.specialty.findMany({ where: { tenantId, branchId, active: true, branch: { active: true } },
      select: { id: true, nameAr: true, nameEn: true, iconKey: true }, orderBy: { nameEn: 'asc' } }));
  }

  doctors(userId: string, tenantId: string, specialtyId: string) {
    return this.scope(userId, tenantId, tx => tx.$queryRaw`SELECT d.id,d."nameAr",d."nameEn",d."bioAr",d."bioEn",d."photoUrl",
      json_agg(json_build_object('id',c.id,'weekday',c.weekday,'startMinute',c."startMinute",'endMinute',c."endMinute",'slotMinutes',c."slotMinutes",'fee',c.fee,'currency',c.currency) ORDER BY c.weekday,c."startMinute") AS schedules
      FROM "Doctor" d JOIN "DoctorClinicSchedule" c ON c."doctorId"=d.id JOIN "Specialty" p ON p.id=c."specialtyId" JOIN "Branch" b ON b.id=p."branchId"
      WHERE d."tenantId"=${tenantId}::uuid AND c."specialtyId"=${specialtyId}::uuid AND d.active AND c.active AND p.active AND b.active AND public.clinic_doctor_enabled(d."tenantId",d."doctorUserId") GROUP BY d.id ORDER BY d."nameEn"`);
  }

  sponsors(userId: string, tenantId: string) {
    return this.scope(userId, tenantId, tx => tx.clinicSponsor.findMany({ where: { tenantId, active: true }, select: { id: true, nameAr: true, nameEn: true }, orderBy: { nameEn: 'asc' } }));
  }

  slots(userId: string, tenantId: string, doctorId: string, specialtyId: string, from: string, to: string) {
    clinicDateRange(from, to);
    const earliest = new Date(Date.now() - 86_400_000).toISOString().slice(0,10);
    const latest = new Date(Date.now() + 36 * 86_400_000).toISOString().slice(0,10);
    if (from < earliest || to > latest) throw new BadRequestException('Date range outside booking horizon');
    return this.scope(userId, tenantId, async tx => {
      const schedules = await tx.$queryRaw<( { id: string; doctorUserId: string; timezone: string; weekday: number; startMinute: number; endMinute: number; slotMinutes: number })[]>`SELECT c.id,c."doctorUserId",b.timezone,c.weekday,c."startMinute",c."endMinute",c."slotMinutes"
        FROM "DoctorClinicSchedule" c JOIN "Doctor" d ON d.id=c."doctorId" JOIN "Specialty" p ON p.id=c."specialtyId" JOIN "Branch" b ON b.id=p."branchId"
        WHERE c."tenantId"=${tenantId}::uuid AND c."doctorId"=${doctorId}::uuid AND c."specialtyId"=${specialtyId}::uuid AND c.active AND d.active AND p.active AND b.active AND public.clinic_doctor_enabled(d."tenantId",d."doctorUserId")`;
      if (!schedules.length) return [];
      const doctorUserId = schedules[0].doctorUserId;
      await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtextextended(${'clinic:' + doctorUserId},0))) AS lock`;
      const desired = schedules.flatMap(schedule => generateClinicSlots(schedule,from,to).filter(slot => slot.startAt > new Date()).map(slot => ({ ...slot, tenantId, doctorId, doctorUserId, scheduleId: schedule.id })));
      if (desired.length > 8000) throw new BadRequestException('Schedule produces too many slots');
      if (desired.length) {
        await tx.appointmentSlot.createMany({ data: desired, skipDuplicates: true });
        const existing = await tx.appointmentSlot.findMany({ where: { tenantId, doctorId, startAt: { in: desired.map(slot=>slot.startAt) }, active: true }, select: { scheduleId: true, startAt: true, endAt: true } });
        const byStart = new Map(existing.map(row => [row.startAt.toISOString(),row]));
        for (const slot of desired) {
          const row = byStart.get(slot.startAt.toISOString());
          if (!row || row.scheduleId !== slot.scheduleId || row.endAt.getTime() !== slot.endAt.getTime()) throw new ConflictException('Conflicting clinic schedule');
        }
      }
      return tx.$queryRaw`SELECT s.id, s."startAt", s."endAt", c.fee::text, c.currency, c."slotMinutes", to_char(s."startAt" AT TIME ZONE b.timezone,'YYYY-MM-DD') AS "localDate", to_char(s."startAt" AT TIME ZONE b.timezone,'HH24:MI') AS "localTime"
        FROM "AppointmentSlot" s JOIN "DoctorClinicSchedule" c ON c.id=s."scheduleId" JOIN "Specialty" p ON p.id=c."specialtyId" JOIN "Branch" b ON b.id=p."branchId"
        WHERE s."tenantId"=${tenantId}::uuid AND s."doctorId"=${doctorId}::uuid AND c."specialtyId"=${specialtyId}::uuid AND s.active AND c.active AND p.active AND b.active
        AND s."startAt">clock_timestamp() AND (s."startAt" AT TIME ZONE b.timezone)::date BETWEEN ${from}::date AND ${to}::date
        AND NOT EXISTS (SELECT 1 FROM "AppointmentHold" h WHERE h."slotId"=s.id AND h.status='ACTIVE' AND h."expiresAt">clock_timestamp())
        AND NOT EXISTS (SELECT 1 FROM "Appointment" a WHERE a."slotId"=s.id AND a.status IN ('PENDING','CONFIRMED','CHECKED_IN')) ORDER BY s."startAt"`;
    });
  }

  hold(userId: string, tenantId: string, slotId: string) { return this.scope(userId, tenantId, tx => acquireBookingHold(tx, tenantId, userId, slotId)); }

  confirm(userId: string, tenantId: string, holdId: string, requestedProfile: string | undefined, details: BookingDetails) {
    return this.scope(userId, tenantId, async tx => { const patient = await resolvePatient(tx, userId, requestedProfile); return confirmBooking(tx, tenantId, userId, patient.id, patient.dependentId, holdId, details); });
  }

  appointments(userId: string, tenantId: string, requestedProfile?: string) {
    return this.scope(userId, tenantId, async tx => {
      const patient = await resolvePatient(tx,userId,requestedProfile);
      const rows = await tx.appointment.findMany({ where: { tenantId, patientId: patient.id, dependentId: patient.dependentId, bookedByUserId: userId }, select: { ...bookingFields, slot: { select: { schedule: { select: { doctor: { select: { id: true, nameAr: true, nameEn: true } }, specialty: { select: { id: true, nameAr: true, nameEn: true, branch: { select: { id: true, nameAr: true, nameEn: true, timezone: true } } } } } } } } }, orderBy: { startAt: 'desc' }, take: 100 });
      return rows.map(row=>({...row,...clinicLocal(row.startAt,row.slot.schedule.specialty.branch.timezone)}));
    }, false, requestedProfile ?? null);
  }

  async allAppointments(userId:string, requestedProfile?:string) {
    const tenants = await this.db.$transaction(async tx=>{
      const patient=await resolvePatient(tx,userId,requestedProfile);
      return tx.$queryRaw<{id:string}[]>`SELECT id FROM public.clinic_owned_tenants(${patient.id}::uuid,${userId}::uuid,${patient.dependentId}::uuid)`;
    });
    const lists=await Promise.all(tenants.map(({id})=>this.appointments(userId,id,requestedProfile)));
    return lists.flat().sort((a,b)=>b.startAt.getTime()-a.startAt.getTime()).slice(0,100);
  }

  reschedule(userId: string, tenantId: string, id: string, requestedProfile: string | undefined, holdId: string, details: BookingDetails) {
    return this.scope(userId, tenantId, async tx => {
      const patient = await resolvePatient(tx,userId,requestedProfile);
      const [old] = await tx.$queryRaw<{ id: string; status: string; future: boolean }[]>`SELECT id,status,"startAt">clock_timestamp() AS future FROM "Appointment"
        WHERE id=${id}::uuid AND "tenantId"=${tenantId}::uuid AND "patientId"=${patient.id}::uuid AND "dependentId" IS NOT DISTINCT FROM ${patient.dependentId}::uuid AND "bookedByUserId"=${userId}::uuid FOR UPDATE`;
      if (!old) throw new NotFoundException();
      if (!old.future || !['PENDING','CONFIRMED'].includes(old.status)) throw new ConflictException('Appointment cannot be rescheduled');
      if (await tx.appointment.findUnique({ where: { holdId }, select: { id: true } })) throw new ConflictException('New hold already used');
      await tx.$executeRaw`UPDATE "Appointment" SET status='CANCELLED',"cancelledAt"=clock_timestamp() WHERE id=${id}::uuid`;
      return confirmBooking(tx,tenantId,userId,patient.id,patient.dependentId,holdId,details);
    });
  }

  cancel(userId: string, tenantId: string, id: string, requestedProfile?: string) {
    return this.scope(userId, tenantId, async tx => {
      const patient = await resolvePatient(tx, userId, requestedProfile);
      const changed = await tx.$queryRaw<{ id: string }[]>`UPDATE "Appointment" SET status='CANCELLED',"cancelledAt"=clock_timestamp()
        WHERE id=${id}::uuid AND "patientId"=${patient.id}::uuid AND "dependentId" IS NOT DISTINCT FROM ${patient.dependentId}::uuid AND "bookedByUserId"=${userId}::uuid AND "tenantId"=${tenantId}::uuid AND status IN ('PENDING','CONFIRMED') AND "startAt">clock_timestamp() RETURNING id`;
      if (!changed.length) {
        const row = await tx.appointment.findFirst({ where: { id, tenantId, patientId: patient.id, dependentId: patient.dependentId, bookedByUserId: userId }, select: bookingFields });
        if (!row) throw new NotFoundException();
        if (row.status === 'CANCELLED') return row;
        throw new ConflictException('Appointment can no longer be cancelled');
      }
      await createUserNotification(tx, userId, 'SYSTEM', 'Appointment cancelled', 'Open mediTrust to review your appointments.');
      return tx.appointment.findUniqueOrThrow({ where: { id }, select: bookingFields });
    }, false, requestedProfile ?? null);
  }

  doctorConfirm(userId: string, tenantId: string, id: string) {
    return this.scope(userId, tenantId, async tx => {
      const changed = await tx.$executeRaw`UPDATE "Appointment" SET status='CONFIRMED' WHERE id=${id}::uuid AND "tenantId"=${tenantId}::uuid AND "doctorUserId"=${userId}::uuid AND status='PENDING' AND "startAt">clock_timestamp()`;
      const row = await tx.appointment.findFirst({ where: { id, tenantId, doctorUserId: userId }, select: { ...bookingFields, bookedByUserId: true } });
      if (!row) throw new NotFoundException();
      if (row.status !== 'CONFIRMED') throw new ConflictException('Appointment cannot be confirmed');
      if (changed) await createUserNotification(tx, row.bookedByUserId, 'SYSTEM', 'Appointment confirmed', 'Open mediTrust to review your appointment.');
      const { bookedByUserId: _, ...result } = row;
      return result;
    }, true);
  }

  private async doctorTenants(userId: string) {
    return this.db.$transaction(async tx => {
      await resolvePatient(tx,userId);
      return tx.$queryRaw<{id:string}[]>`SELECT t.id FROM "ClinicTenant" t JOIN "Doctor" d ON d."tenantId"=t.id WHERE d."doctorUserId"=${userId}::uuid AND d.active AND public.clinic_doctor_enabled(t.id,d."doctorUserId")`;
    });
  }

  async doctorAccess(userId: string) { return { enabled: (await this.doctorTenants(userId)).length > 0 }; }

  async doctorAppointments(userId: string) {
    const tenants = await this.doctorTenants(userId);
    if (!tenants.length) throw new ForbiddenException();
    const rows = await Promise.all(tenants.map(({id})=>this.scope(userId,id,async tx=>{
      const appointments = await tx.appointment.findMany({where:{tenantId:id,doctorUserId:userId,status:{in:['PENDING','CONFIRMED']},startAt:{gt:new Date()}},select:{id:true,tenantId:true,startAt:true,endAt:true,status:true,visitType:true,firstName:true,lastName:true,slot:{select:{schedule:{select:{specialty:{select:{nameAr:true,nameEn:true,branch:{select:{nameAr:true,nameEn:true,timezone:true}}}}}}}}},orderBy:{startAt:'asc'},take:100});
      return appointments.map(row=>({...row,...clinicLocal(row.startAt,row.slot.schedule.specialty.branch.timezone)}));
    },true)));
    return rows.flat().sort((a,b)=>a.startAt.getTime()-b.startAt.getTime());
  }
}


