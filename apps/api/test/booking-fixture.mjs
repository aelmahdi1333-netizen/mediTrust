import 'reflect-metadata';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {generateKeyPair,exportJWK,SignJWT} from 'jose';
import {PrismaPg} from '@prisma/adapter-pg';
import {PrismaClient} from '../../../dist/generated/prisma/client.js';
import {createApp} from '../../../dist/http.js';
export async function bookingFixture(t){
 const ownerUrl=process.env.TEST_MIGRATION_DATABASE_URL,runtimeUrl=process.env.TEST_DATABASE_URL;
 assert.ok(ownerUrl&&runtimeUrl);assert.notEqual(ownerUrl,runtimeUrl);
 const owner=new PrismaClient({adapter:new PrismaPg({connectionString:ownerUrl})});
 const runtime=new PrismaClient({adapter:new PrismaPg({connectionString:runtimeUrl})});
 const keys=await generateKeyPair('RS256'),jwk={...await exportJWK(keys.publicKey),kid:'booking-test',alg:'RS256',use:'sig'};
 const jwks=createServer((_req,res)=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify({keys:[jwk]}));});
 await new Promise(r=>jwks.listen(0,'127.0.0.1',r));
 const issuer='http://127.0.0.1:'+jwks.address().port,dir=await mkdtemp(join(tmpdir(),'mt-booking-')),tag=randomUUID();
 Object.assign(process.env,{NODE_ENV:'test',DATABASE_URL:runtimeUrl,OIDC_ISSUER:issuer,OIDC_AUDIENCE:'medical-api',OIDC_JWKS_URL:issuer+'/jwks',OIDC_MFA_ACR:'mfa',SMTP_URL:'smtp://127.0.0.1:9',SMTP_FROM:'test@example.test',WEB_SESSION_KEY:'29'.repeat(32),WEB_OIDC_CLIENT_ID:'test-web',EMERGENCY_KEY:'17'.repeat(32),PRIVATE_UPLOAD_DIR:dir,APPOINTMENT_MIN_LEAD_MINUTES:'60',APPOINTMENT_MAX_DAYS_AHEAD:'30',APPOINTMENT_CANCEL_CUTOFF_MINUTES:'120'});
 const users=[],patientIds=[];
 let company,provider,specialty,doctorProfile,app,secondCompany,secondProvider;
 t.after(async()=>{
  try {
  if(app)await app.close();
  await owner.idempotencyKey.deleteMany({where:{userId:{in:users}}});
  await owner.appointment.deleteMany({where:{patientId:{in:patientIds}}});
  await owner.personalTask.deleteMany({where:{patientId:{in:patientIds}}});
  await owner.aiQuestion.deleteMany({where:{patientId:{in:patientIds}}});
  await owner.clinicAccessPass.deleteMany({where:{patientId:{in:patientIds}}});
  await owner.prescriptionReviewRequest.deleteMany({where:{patientId:{in:patientIds}}});
  await owner.doctorSubmission.deleteMany({where:{OR:[{patientUserId:{in:users}},{doctorUserId:{in:users}}]}});
  await owner.medicalEntry.deleteMany({where:{patientId:{in:patientIds}}});
  await owner.document.deleteMany({where:{patientId:{in:patientIds}}});
  await owner.familyDependent.deleteMany({where:{patientId:{in:patientIds}}});
  await owner.notification.deleteMany({where:{userId:{in:users}}});
  await owner.auditEvent.deleteMany({where:{actorId:{in:users}}});
  if(doctorProfile){await owner.availabilitySlot.deleteMany({where:{doctorProfileId:doctorProfile.id}});await owner.doctorProfile.deleteMany({where:{id:doctorProfile.id}});}
  if(secondProvider)await owner.provider.deleteMany({where:{id:secondProvider.id}});
  if(secondCompany){await owner.membership.deleteMany({where:{companyId:secondCompany.id}});await owner.company.deleteMany({where:{id:secondCompany.id}});}
  if(provider)await owner.provider.deleteMany({where:{id:provider.id}});
  if(specialty)await owner.specialty.deleteMany({where:{id:specialty.id}});
  if(company){await owner.membership.deleteMany({where:{companyId:company.id}});await owner.company.deleteMany({where:{id:company.id}});}
  await owner.patientProfile.deleteMany({where:{id:{in:patientIds}}});
  await owner.supportRequest.deleteMany({where:{userId:{in:users}}});
  await owner.user.deleteMany({where:{id:{in:users}}});} finally {
  await Promise.all([owner.$disconnect(),runtime.$disconnect()]);
  await new Promise(r=>jwks.close(r));await rm(dir,{recursive:true,force:true});
  }
 });
 async function actor(name,role='USER',activated=true){
  const u=await owner.user.create({data:{subject:tag+'-'+name,email:name+'-'+tag+'@example.test',displayName:'TEST-'+name,platformRole:role,activatedAt:activated?new Date():null}});
  users.push(u.id);
  const p=await owner.patientProfile.create({data:{userId:u.id}});patientIds.push(p.id);
  const token=await new SignJWT({email:u.email,email_verified:true,acr:'mfa',auth_time:Math.floor(Date.now()/1000)}).setProtectedHeader({alg:'RS256',kid:'booking-test'}).setSubject(u.subject).setIssuer(issuer).setAudience('medical-api').setIssuedAt().setExpirationTime('5 minutes').sign(keys.privateKey);
  return {id:u.id,patientId:p.id,token};
 }
 const operator=await actor('operator','OPERATOR'),alice=await actor('alice'),bob=await actor('bob'),doctor=await actor('doctor'),guest=await actor('guest','USER',false);
 const dependent=await owner.familyDependent.create({data:{patientId:alice.patientId,fullName:'TEST dependent A',relation:'CHILD'}});
 const otherDependent=await owner.familyDependent.create({data:{patientId:bob.patientId,fullName:'TEST dependent B',relation:'CHILD'}});
 company=await owner.company.create({data:{name:'TEST company '+tag,type:'HOSPITAL',status:'ACTIVE',requesterId:operator.id,activatedAt:new Date()}});
 await owner.membership.create({data:{companyId:company.id,userId:doctor.id,role:'DOCTOR'}});
 specialty=await owner.specialty.create({data:{code:'TEST-'+tag,nameAr:'اختبار',nameEn:'TEST specialty'}});
 provider=await owner.provider.create({data:{companyId:company.id,name:'TEST provider '+tag,type:'HOSPITAL',area:'TEST',city:'TEST',addressLine:'TEST'}});
 await owner.providerSpecialty.create({data:{providerId:provider.id,specialtyId:specialty.id}});
 doctorProfile=await owner.doctorProfile.create({data:{userId:doctor.id,specialtyId:specialty.id}});
 app=await createApp(true);await app.listen(0,'127.0.0.1');const base=(await app.getUrl())+'/v1';
 async function request(method,path,who,body,key){const res=await fetch(base+path,{method,headers:{...(who?{Authorization:'Bearer '+who.token}:{}),...(body?{'Content-Type':'application/json'}:{}),...(key?{'Idempotency-Key':key}:{})},body:body?JSON.stringify(body):undefined});return {status:res.status,json:await res.json()};}
 async function api(method,path,who,expected,body,key){const r=await request(method,path,who,body,key);assert.equal(r.status,expected,method+' '+path+' '+JSON.stringify(r.json));return r.json;}
 const startBase=Math.ceil((Date.now()+4*86400000)/60000)*60000;
 function slotBody(minutes=0,duration=30){return {doctorUserId:doctor.id,providerId:provider.id,startsAt:new Date(startBase+minutes*60000).toISOString(),endsAt:new Date(startBase+(minutes+duration)*60000).toISOString()};}
 async function slot(minutes=0,duration=30){return (await api('POST','/operations/directory/slots',operator,201,slotBody(minutes,duration))).id;}
 async function secondFacility(){
  if(secondProvider)return secondProvider;
  secondCompany=await owner.company.create({data:{name:'TEST second company '+tag,type:'HOSPITAL',status:'ACTIVE',requesterId:operator.id,activatedAt:new Date()}});
  await owner.membership.create({data:{companyId:secondCompany.id,userId:doctor.id,role:'DOCTOR'}});
  secondProvider=await owner.provider.create({data:{companyId:secondCompany.id,name:'TEST second provider '+tag,type:'HOSPITAL',area:'TEST',city:'TEST',addressLine:'TEST'}});
  await owner.providerSpecialty.create({data:{providerId:secondProvider.id,specialtyId:specialty.id}});
  return secondProvider;
 }
 return {base,secondFacility,owner,runtime,operator,alice,bob,doctor,guest,dependent,otherDependent,provider,doctorProfile,company,tag,api,request,slot,slotBody};
}
