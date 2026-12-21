import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { generateKeyPair,exportJWK,SignJWT } from 'jose';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../../dist/generated/prisma/client.js';
import { createApp } from '../../../dist/http.js';

test('MT31: signed directory reads, operator writes, membership and provider isolation, duplicate conflict', async t=>{
 const ownerUrl=process.env.TEST_MIGRATION_DATABASE_URL,runtimeUrl=process.env.TEST_DATABASE_URL;
 assert.ok(ownerUrl&&runtimeUrl);assert.notEqual(ownerUrl,runtimeUrl);
 const owner=new PrismaClient({adapter:new PrismaPg({connectionString:ownerUrl})});
 const {publicKey,privateKey}=await generateKeyPair('RS256');
 const key={...await exportJWK(publicKey),kid:'mt31',alg:'RS256',use:'sig'};
 const jwks=createServer((_req,res)=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify({keys:[key]}));});
 await new Promise(resolve=>jwks.listen(0,'127.0.0.1',resolve));
 const issuer='http://127.0.0.1:'+jwks.address().port;
 const imageDir=await mkdtemp(join(tmpdir(),'mt31-'));
 Object.assign(process.env,{NODE_ENV:'test',DATABASE_URL:runtimeUrl,OIDC_ISSUER:issuer,OIDC_AUDIENCE:'medical-api',OIDC_JWKS_URL:issuer+'/jwks',OIDC_MFA_ACR:'mfa',SMTP_URL:'smtp://127.0.0.1:9',SMTP_FROM:'test@example.test',WEB_SESSION_KEY:'29'.repeat(32),WEB_OIDC_CLIENT_ID:'test-web',EMERGENCY_KEY:'17'.repeat(32),PRIVATE_UPLOAD_DIR:imageDir});
 const tag=randomUUID();
 const users=[];
 let company,providerId,specialtyId,doctorProfileId;
 let app;
 t.after(async()=>{
  if(app)await app.close();
  if(doctorProfileId)await owner.doctorProfile.deleteMany({where:{id:doctorProfileId}});
  if(providerId)await owner.provider.deleteMany({where:{id:providerId}});
  if(specialtyId)await owner.specialty.deleteMany({where:{id:specialtyId}});
  if(company){await owner.membership.deleteMany({where:{companyId:company.id}});await owner.company.deleteMany({where:{id:company.id}});}
  await owner.user.deleteMany({where:{id:{in:users.map(u=>u.id)}}});
  await owner.$disconnect();
  await new Promise(resolve=>jwks.close(resolve));
  await rm(imageDir,{recursive:true,force:true});
 });
 async function actor(name,role='USER'){
  const u=await owner.user.create({data:{subject:tag+'-'+name,email:name+'-'+tag+'@example.test',displayName:'TEST-'+name+'-'+tag,platformRole:role,activatedAt:new Date()}});
  users.push(u);
  const token=await new SignJWT({email:u.email,email_verified:true,acr:'mfa',auth_time:Math.floor(Date.now()/1000)}).setProtectedHeader({alg:'RS256',kid:'mt31'}).setSubject(u.subject).setIssuer(issuer).setAudience('medical-api').setIssuedAt().setExpirationTime('5 minutes').sign(privateKey);
  return {u,token};
 }
 const op=await actor('operator','OPERATOR'),patient=await actor('patient'),doctor=await actor('doctor');
 company=await owner.company.create({data:{name:'TEST-company-'+tag,type:'HOSPITAL',status:'ACTIVE',requesterId:op.u.id,activatedAt:new Date()}});
 const member=await owner.membership.create({data:{companyId:company.id,userId:doctor.u.id,role:'DOCTOR'}});
 app=await createApp(true);await app.listen(0,'127.0.0.1');
 const base=(await app.getUrl())+'/v1';
 async function api(method,path,token,expected,data){const response=await fetch(base+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(data?{'Content-Type':'application/json'}:{})},body:data?JSON.stringify(data):undefined});const json=await response.json();assert.equal(response.status,expected,method+' '+path+': '+JSON.stringify(json));return json;}
 await api('GET','/me/providers',null,401);
 assert.deepEqual(await api('GET','/me/providers?q='+tag,patient.token,200),{items:[],nextCursor:null});
 const spData={code:'test-'+tag,nameAr:'اختبار',nameEn:'TEST specialty',sortOrder:1,active:true};
 await api('POST','/operations/directory/specialties',patient.token,403,spData);
 specialtyId=(await api('POST','/operations/directory/specialties',op.token,201,spData)).id;
 const pData={companyId:company.id,name:'TEST-provider-'+tag,type:'HOSPITAL',area:'TEST area',addressLine:'TEST address',city:'TEST city',phone:null,emergencyPhone:null,open24Hours:false,active:true,specialtyIds:[specialtyId]};
 providerId=(await api('POST','/operations/directory/providers',op.token,201,pData)).id;
 await api('POST','/operations/directory/providers',op.token,409,pData);
 doctorProfileId=(await api('POST','/operations/directory/doctors',op.token,201,{userId:doctor.u.id,specialtyId,title:'TEST doctor',bioAr:null,bioEn:null,languages:['ar'],active:true})).id;
 const list=await api('GET','/me/providers?q='+tag,patient.token,200);
 assert.equal(list.items.length,1);assert.equal(list.items[0].id,providerId);assert.equal(list.nextCursor,null);
 assert.deepEqual(list.items[0].specialtyIds,[specialtyId]);
 const detail=await api('GET','/me/providers/'+providerId,patient.token,200);
 assert.equal(detail.doctors[0].doctorUserId,doctor.u.id);
 assert.equal(detail.doctors[0].nextAvailableAt,null);assert.equal(detail.specialties[0].doctorCount,1);
 const doctorDetail=(await api('GET','/me/doctors/'+doctor.u.id,patient.token,200)).doctor;
 assert.deepEqual(doctorDetail.providers,[{id:providerId,name:pData.name}]);assert.equal(doctorDetail.photoPath,null);
 const photo=await fetch(base+'/me/doctors/'+doctor.u.id+'/photo',{headers:{Authorization:'Bearer '+patient.token}});assert.equal(photo.status,404);
 await owner.membership.update({where:{id:member.id},data:{endedAt:new Date()}});
 await api('GET','/me/doctors/'+doctor.u.id,patient.token,404);
 await owner.company.update({where:{id:company.id},data:{status:'PENDING'}});
 assert.deepEqual(await api('GET','/me/providers?q='+tag,patient.token,200),{items:[],nextCursor:null});
});
