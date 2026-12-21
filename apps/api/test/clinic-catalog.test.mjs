import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../../dist/generated/prisma/client.js';
import { ClinicCatalogController } from '../../../dist/clinic-catalog.controller.js';

test('catalog: actual hospital linkage, fresh operator MFA and cross-tenant checks', async context => {
  const ownerUrl = process.env.TEST_MIGRATION_DATABASE_URL, runtimeUrl = process.env.TEST_DATABASE_URL;
  assert.ok(ownerUrl && runtimeUrl && ownerUrl !== runtimeUrl);
  const owner = new PrismaClient({adapter:new PrismaPg({connectionString:ownerUrl})});
  const db = new PrismaClient({adapter:new PrismaPg({connectionString:runtimeUrl})});
  const operator = randomUUID(), doctor = randomUUID(), company = randomUUID(), other = randomUUID();
  const ids = [operator,doctor], companies=[company,other];
  let tenants = [];
  context.after(async ()=>{
    try {
      await owner.clinicTenantAccess.deleteMany({where:{tenantId:{in:tenants}}});
      await owner.doctorClinicSchedule.deleteMany({where:{tenantId:{in:tenants}}});
      await owner.doctor.deleteMany({where:{tenantId:{in:tenants}}});
      await owner.specialty.deleteMany({where:{tenantId:{in:tenants}}});
      await owner.branch.deleteMany({where:{tenantId:{in:tenants}}});
      await owner.clinicSponsor.deleteMany({where:{tenantId:{in:tenants}}});
      await owner.clinicTenant.deleteMany({where:{id:{in:tenants}}});
      await owner.auditEvent.deleteMany({where:{actorId:operator}});
      await owner.membership.deleteMany({where:{companyId:{in:companies}}});
      await owner.company.deleteMany({where:{id:{in:companies}}});
      await owner.user.deleteMany({where:{id:{in:ids}}});
    } finally {await owner.$disconnect();await db.$disconnect();}
  });
  await owner.user.create({data:{id:operator,subject:'test-'+operator,email:operator+'@example.invalid',platformRole:'OPERATOR'}});
  await owner.user.create({data:{id:doctor,subject:'test-'+doctor,email:doctor+'@example.invalid'}});
  for(const id of companies) await owner.company.create({data:{id,name:'TEST_ONLY',type:'HOSPITAL',status:'ACTIVE',requesterId:operator}});
  await owner.membership.create({data:{companyId:company,userId:doctor,role:'DOCTOR'}});
  const identity = {subject:'test-'+operator,email:operator+'@example.invalid',mfa:true,authTime:Math.floor(Date.now()/1000),issuedAt:Math.floor(Date.now()/1000)};
  const controller = new ClinicCatalogController({current:async()=>owner.user.findUniqueOrThrow({where:{id:operator}})},db);
  const nonOperator = new ClinicCatalogController({current:async()=>owner.user.findUniqueOrThrow({where:{id:doctor}})},db);
  const names={nameAr:'TEST_ONLY',nameEn:'TEST_ONLY'};
  await assert.rejects(nonOperator.catalog(identity),e=>e.getStatus()===403);
  await assert.rejects(controller.catalog({...identity,mfa:false}),e=>e.getStatus()===403);
  await assert.rejects(db.clinicTenant.create({data:{companyId:company,...names}}));
  const first=await controller.createTenant(identity,{...names,companyId:company,publicBooking:false}); tenants.push(first.id);
  const second=await controller.createTenant(identity,{...names,companyId:other,publicBooking:false}); tenants.push(second.id);
  await assert.rejects(controller.createTenant(identity,{...names,companyId:company,publicBooking:false}),e=>e.getStatus()===409);
  const branch=await controller.createBranch(identity,first.id,{...names,timezone:'Africa/Cairo'});
  await assert.rejects(controller.createSpecialty(identity,second.id,{...names,branchId:branch.id}),e=>e.getStatus()===404);
  const specialty=await controller.createSpecialty(identity,first.id,{...names,branchId:branch.id});
  await assert.rejects(controller.createDoctor(identity,second.id,{...names,doctorUserId:doctor}),e=>e.getStatus()===400);
  const listing=await controller.createDoctor(identity,first.id,{...names,doctorUserId:doctor});
  const input={doctorId:listing.id,specialtyId:specialty.id,weekday:1,startMinute:600,endMinute:660,slotMinutes:15,fee:'0',currency:'EGP'};
  const schedule=await controller.createSchedule(identity,first.id,input);
  assert.equal(schedule.slotMinutes,15);
  await assert.rejects(controller.createSchedule(identity,first.id,input),e=>e.getStatus()===409);
  assert.equal((await controller.visibility(identity,first.id,{publicBooking:true})).publicBooking,true);
  assert.ok((await controller.catalog(identity)).some(row=>row.id===first.id));
});
