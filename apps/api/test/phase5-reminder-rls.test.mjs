import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PrismaPg} from '@prisma/adapter-pg';
import {PrismaClient} from '../../../dist/generated/prisma/client.js';
import {ReminderDispatcher} from '../../../dist/reminders.js';

test('Phase 5: runtime dispatcher claims due tasks from multiple patient RLS scopes exactly once',{timeout:30000},async()=>{
 const ownerUrl=process.env.TEST_MIGRATION_DATABASE_URL, runtimeUrl=process.env.TEST_DATABASE_URL;
 assert.ok(ownerUrl&&runtimeUrl);assert.notEqual(ownerUrl,runtimeUrl);
 const owner=new PrismaClient({adapter:new PrismaPg({connectionString:ownerUrl})});
 const runtime=new PrismaClient({adapter:new PrismaPg({connectionString:runtimeUrl})});
 const users=[], patients=[], tag=randomUUID();
 try {
  for(const label of ['a','b']){
   const user=await owner.user.create({data:{subject:tag+'-'+label,email:tag+'-'+label+'@example.test',activatedAt:new Date()}});
   users.push(user.id);
   const patient=await owner.patientProfile.create({data:{userId:user.id}});
   patients.push(patient.id);
  }
  const due=new Date(Date.now()-60000);
  const taskA=await owner.personalTask.create({data:{patientId:patients[0],kind:'APPOINTMENT',title:'TEST private A',dueAt:due}});
  const taskB=await owner.personalTask.create({data:{patientId:patients[1],kind:'OTHER',title:'TEST private B',dueAt:due}});
  const future=await owner.personalTask.create({data:{patientId:patients[0],kind:'OTHER',title:'TEST future',dueAt:new Date(Date.now()+86400000)}});
  assert.equal(await runtime.personalTask.count({where:{id:{in:[taskA.id,taskB.id]}}}),0);
  const dispatcher=new ReminderDispatcher(runtime,{sendTransactionalEmail:async()=>true});
  const results=await Promise.allSettled([dispatcher.dispatchDueReminders(),dispatcher.dispatchDueReminders()]);
  for(const r of results)if(r.status==='rejected')throw r.reason;
  assert.ok(results.reduce((sum,r)=>sum+r.value.dispatched,0)>=2);
  for(const task of [taskA,taskB])assert.ok((await owner.personalTask.findUniqueOrThrow({where:{id:task.id}})).remindedAt);
  assert.equal((await owner.personalTask.findUniqueOrThrow({where:{id:future.id}})).remindedAt,null);
  for(const userId of users)assert.equal(await owner.notification.count({where:{userId,kind:'TASK_REMINDER'}}),1);
 } finally {
  try {
   await owner.notification.deleteMany({where:{userId:{in:users}}});
   await owner.personalTask.deleteMany({where:{patientId:{in:patients}}});
   await owner.patientProfile.deleteMany({where:{id:{in:patients}}});
   await owner.user.deleteMany({where:{id:{in:users}}});
  } finally {
   await Promise.all([owner.$disconnect(),runtime.$disconnect()]);
  }
 }
});
