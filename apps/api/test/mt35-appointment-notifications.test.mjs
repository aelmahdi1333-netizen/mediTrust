import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';import {bookingFixture} from './booking-fixture.mjs';
test('MT35: notification and persistent reminder follow lifecycle without exposing patient data',async t=>{
 const f=await bookingFixture(t),first=await f.slot(),second=await f.slot(120);
 const home=await f.api('GET','/me/home',f.alice,200);assert.equal(home.nextAppointment,null);assert.equal(home.counts.upcomingAppointments,0);assert.ok(home.providers.length<=3&&home.specialties.length<=6);
 const key=randomUUID(),body={doctorUserId:f.doctor.id,providerId:f.provider.id,specialtyId:f.doctorProfile.specialtyId,slotId:first,dependentId:f.dependent.id,reason:'TEST private reason'};
 const a=(await f.api('POST','/me/appointments',f.alice,201,body,key)).appointment;
 await f.api('POST','/me/appointments',f.alice,201,body,key);
 const bookedHome=await f.api('GET','/me/home',f.alice,200);assert.equal(bookedHome.nextAppointment.id,a.id);assert.equal(bookedHome.counts.upcomingAppointments,1);assert.equal(bookedHome.counts.unreadNotifications,1);
 let task=await f.owner.personalTask.findUnique({where:{id:a.id}});assert.equal(task.patientId,f.alice.patientId);assert.equal(task.completedAt,null);assert.equal(task.remindedAt,null);
 assert.equal(await f.owner.notification.count({where:{userId:f.alice.id,kind:'TASK_REMINDER'}}),1);
 await f.api('POST','/me/appointments/'+a.id+'/reschedule',f.alice,200,{slotId:second});
 const moved=await f.owner.personalTask.findUnique({where:{id:a.id}});assert.ok(moved.dueAt>task.dueAt);
 await f.api('POST','/me/appointments/'+a.id+'/cancel',f.alice,200,{});
 assert.ok((await f.owner.personalTask.findUnique({where:{id:a.id}})).completedAt);
 const notifications=await f.owner.notification.findMany({where:{userId:f.alice.id,kind:'TASK_REMINDER'}});assert.equal(notifications.length,3);assert.ok(notifications.every(n=>!n.body.includes('TEST private reason')&&!n.body.includes(f.dependent.fullName)));
 assert.equal(await f.owner.notification.count({where:{userId:f.bob.id,kind:'TASK_REMINDER'}}),0);
 await f.api('GET','/me/home',null,401);await f.api('POST','/me/appointments/'+a.id+'/cancel',f.alice,409,{});
});
