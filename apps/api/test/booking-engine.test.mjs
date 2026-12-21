import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../../dist/generated/prisma/client.js';
import { BookingEngine, holdMinutes } from '../../../dist/booking-engine.js';
import { generateClinicSlots } from '../../../dist/slot-generation.js';

test('weekly schedule uses actual duration, local dates, and skips partial intervals', () => {
  const result = generateClinicSlots({ weekday: 1, startMinute: 840, endMinute: 905, slotMinutes: 20, timezone: 'Africa/Cairo' }, '2026-12-21', '2026-12-28');
  assert.equal(result.length, 6);
  assert.equal(result[0].startAt.toISOString(), '2026-12-21T12:00:00.000Z');
  assert.equal(result[2].endAt.toISOString(), '2026-12-21T13:00:00.000Z');
  assert.throws(() => generateClinicSlots({ weekday: 1, startMinute: 0, endMinute: 60, slotMinutes: 20, timezone: 'UTC' }, '2026-02-30', '2026-03-02'));
  assert.throws(() => holdMinutes('0'));
  assert.equal(holdMinutes('7'), 7);
});

test('ambiguous and nonexistent DST clinic boundaries are skipped', () => {
  const schedule = { weekday: 7, startMinute: 90, endMinute: 180, slotMinutes: 30, timezone: 'America/New_York' };
  assert.deepEqual(generateClinicSlots(schedule, '2026-11-01', '2026-11-01'), []);
  assert.deepEqual(generateClinicSlots({ ...schedule, startMinute: 120 }, '2026-03-08', '2026-03-08'), []);
});

test('restricted PostgreSQL: tenant, family ownership, contention, expiry, cancellation and reminders', async context => {
  const ownerUrl = process.env.TEST_MIGRATION_DATABASE_URL;
  const runtimeUrl = process.env.TEST_DATABASE_URL;
  assert.ok(ownerUrl && runtimeUrl && ownerUrl !== runtimeUrl);
  const owner = new PrismaClient({ adapter: new PrismaPg({ connectionString: ownerUrl }) });
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: runtimeUrl }) });
  const engine = new BookingEngine(db);
  const tenant = randomUUID(), otherTenant = randomUUID(), branch = randomUUID(), specialty = randomUUID(), doctor = randomUUID(), schedule = randomUUID();
  const company = randomUUID(), otherCompany = randomUUID();
  const user1 = randomUUID(), user2 = randomUUID(), doctorUserId = randomUUID(), family = randomUUID();
  const users = [user1, user2, doctorUserId];
  context.after(async () => {
    try {
      await owner.notification.deleteMany({ where: { userId: { in: users } } });
      await owner.appointment.deleteMany({ where: { tenantId: tenant } });
      await owner.appointmentHold.deleteMany({ where: { tenantId: tenant } });
      await owner.appointmentSlot.deleteMany({ where: { tenantId: tenant } });
      await owner.doctorClinicSchedule.deleteMany({ where: { tenantId: tenant } });
      await owner.doctor.deleteMany({ where: { tenantId: tenant } });
      await owner.specialty.deleteMany({ where: { tenantId: tenant } });
      await owner.branch.deleteMany({ where: { tenantId: tenant } });
      await owner.clinicTenant.deleteMany({ where: { id: { in: [tenant, otherTenant] } } });
      await owner.familyDependent.deleteMany({ where: { id: family } });
      await owner.patientProfile.deleteMany({ where: { userId: { in: users } } });
      await owner.membership.deleteMany({ where: { companyId: { in: [company, otherCompany] } } });
      await owner.company.deleteMany({ where: { id: { in: [company, otherCompany] } } });
      await owner.user.deleteMany({ where: { id: { in: users } } });
    } finally { await db.$disconnect(); await owner.$disconnect(); }
  });
  for (const id of users) {
    await owner.user.create({ data: { id, subject: 'test-booking-' + id, email: id + '@example.invalid', activatedAt: new Date() } });
    await owner.patientProfile.create({ data: { userId: id } });
  }
  const profile = await owner.patientProfile.findUniqueOrThrow({ where: { userId: user1 } });
  await owner.familyDependent.create({ data: { id: family, patientId: profile.id, fullName: 'TEST_ONLY', relation: 'OTHER', birthDate: new Date('2010-01-01Z') } });
  for (const id of [company, otherCompany]) await owner.company.create({ data: { id, name: 'TEST_ONLY', type: 'HOSPITAL', status: 'ACTIVE', requesterId: user1 } });
  await owner.membership.create({ data: { companyId: company, userId: doctorUserId, role: 'DOCTOR' } });
  await owner.clinicTenant.create({ data: { id: tenant, companyId: company, nameAr: 'TEST_ONLY', nameEn: 'TEST_ONLY', publicBooking: true } });
  await owner.clinicTenant.create({ data: { id: otherTenant, companyId: otherCompany, nameAr: 'TEST_ONLY', nameEn: 'TEST_ONLY' } });
  await owner.branch.create({ data: { id: branch, tenantId: tenant, nameAr: 'TEST_ONLY', nameEn: 'TEST_ONLY', timezone: 'UTC' } });
  await owner.specialty.create({ data: { id: specialty, tenantId: tenant, branchId: branch, nameAr: 'TEST_ONLY', nameEn: 'TEST_ONLY' } });
  await owner.doctor.create({ data: { id: doctor, tenantId: tenant, doctorUserId, nameAr: 'TEST_ONLY', nameEn: 'TEST_ONLY' } });
  const day = new Date(Date.now() + 2 * 3600000);
  if (day.getUTCHours() >= 23) day.setUTCHours(24,0,0,0);
  const minute = day.getUTCHours()*60+day.getUTCMinutes(), date = day.toISOString().slice(0,10);
  const expectedTime = String(day.getUTCHours()).padStart(2,'0')+':'+String(day.getUTCMinutes()).padStart(2,'0');
  await owner.doctorClinicSchedule.create({ data: { id: schedule, tenantId: tenant, doctorId: doctor, doctorUserId, specialtyId: specialty, weekday: day.getUTCDay() || 7, startMinute: minute, endMinute: minute+60, slotMinutes: 20, fee: '100', currency: 'EGP' } });
  assert.ok((await engine.branches(user1)).some(row => row.id === branch));
  assert.ok(!(await engine.branches(user1)).some(row => row.tenantId === otherTenant));
  await assert.rejects(engine.slots(user1,otherTenant,doctor,specialty,date,date), e => e.getStatus() === 404);
  const slots = await engine.slots(user1,tenant,doctor,specialty,date,date);
  assert.equal(slots.length, 3);
  assert.equal(slots[0].localDate,date);
  assert.equal(slots[0].localTime,expectedTime);
  assert.equal(slots[0].slotMinutes, 20);
  const details = { visitType: 'FIRST_VISIT', firstName: 'TEST', lastName: 'ONLY', gender: 'UNDISCLOSED', dateOfBirth: '2010-01-01', contactMobile: '0000000' };
  const first = await engine.hold(user1,tenant,slots[0].id);
  await assert.rejects(engine.hold(user2,tenant,slots[0].id), e => e.getStatus() === 409);
  await assert.rejects(engine.confirm(user2,tenant,first.id,family,details), e => e.getStatus() === 404);
  const pair = await Promise.all([engine.confirm(user1,tenant,first.id,family,details), engine.confirm(user1,tenant,first.id,family,details)]);
  assert.equal(pair[0].id,pair[1].id);
  assert.equal(pair[0].patientId,profile.id);
  assert.equal(pair[0].dependentId,family);
  assert.equal(String(pair[0].fee),'100');
  const familyBookings=await engine.appointments(user1,tenant,family);
  assert.equal(familyBookings.length,1);
  assert.equal(familyBookings[0].slot.schedule.doctor.id,doctor);
  assert.equal(familyBookings[0].localDate,date);
  assert.equal((await engine.appointments(user1,tenant)).length,0);
  await assert.rejects(engine.cancel(user2,tenant,pair[0].id), e => e.getStatus() === 404);
  assert.equal((await engine.doctorAccess(user1)).enabled,false);
  await assert.rejects(engine.doctorAppointments(user1), e=>e.getStatus()===403);
  assert.equal((await engine.doctorAppointments(doctorUserId))[0].id,pair[0].id);
  const confirmed = await engine.doctorConfirm(doctorUserId,tenant,pair[0].id);
  assert.equal(confirmed.status,'CONFIRMED');
  await db.$queryRaw`SELECT public.clinic_dispatch_reminders()`;
  await db.$queryRaw`SELECT public.clinic_dispatch_reminders()`;
  const events = await owner.notification.findMany({ where: { userId: user1 } });
  assert.equal(events.length,3);
  assert.equal(events.filter(row=>row.kind==='TASK_REMINDER').length,1);
  assert.ok(events.every(row=>!row.body.includes(family)));
  assert.equal((await engine.allAppointments(user1,family))[0].id,pair[0].id);
  assert.equal((await engine.allAppointments(user1)).length,0);
  await owner.clinicTenant.update({where:{id:tenant},data:{publicBooking:false}});
  assert.equal((await engine.allAppointments(user1,family))[0].id,pair[0].id);
  await assert.rejects(engine.hold(user1,tenant,slots[2].id), e=>e.getStatus()===404);
  assert.equal((await engine.cancel(user1,tenant,pair[0].id,family)).status,'CANCELLED');
  await owner.clinicTenant.update({where:{id:tenant},data:{publicBooking:true}});
  const race = await Promise.allSettled([engine.hold(user1,tenant,slots[1].id),engine.hold(user2,tenant,slots[1].id)]);
  assert.equal(race.filter(row=>row.status==='fulfilled').length,1);
  const winning = race.find(row=>row.status==='fulfilled').value;
  await owner.$executeRaw`UPDATE "AppointmentHold" SET "createdAt"=clock_timestamp()-interval '3 minutes',"expiresAt"=clock_timestamp()-interval '1 minute' WHERE id=${winning.id}::uuid`;
  const renewed = await engine.hold(user2,tenant,slots[1].id);
  assert.notEqual(renewed.id,winning.id);
  assert.equal((await owner.appointmentHold.findUnique({where:{id:winning.id}})).status,'EXPIRED');
  const replacement = await engine.hold(user1,tenant,slots[0].id);
  assert.notEqual(replacement.id,first.id);
  const original = await engine.confirm(user1,tenant,replacement.id,family,details);
  await assert.rejects(engine.reschedule(user1,tenant,original.id,family,renewed.id,details), e => e.getStatus() === 404);
  assert.equal((await engine.appointments(user1,tenant,family)).find(row=>row.id===original.id).status,'PENDING');
  const newHold = await engine.hold(user1,tenant,slots[2].id);
  const moved = await engine.reschedule(user1,tenant,original.id,family,newHold.id,details);
  assert.equal(moved.slotId,slots[2].id);
  assert.equal((await engine.appointments(user1,tenant,family)).find(row=>row.id===original.id).status,'CANCELLED');
});




