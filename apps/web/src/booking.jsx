import React, {useEffect, useRef, useState} from 'react';
import {dayInZone, addDays, clinicDays, slotGroup, holdBody, confirmBody} from './booking-helpers.js';
import './booking.css';

const doctorCopy={ar:{queue:'مواعيد الطبيب',confirmDoctor:'تأكيد الموعد',mfa:'تحقق إضافي مطلوب لفتح مواعيد الطبيب',stepUp:'التحقق الآن'},en:{queue:'Doctor appointments',confirmDoctor:'Confirm appointment',mfa:'Recent verification is required to open doctor appointments',stepUp:'Verify now'}};
const copy = {
  ar: {title:'حجز العيادات', book:'حجز موعد', mine:'مواعيدي', branch:'اختر الفرع', specialty:'اختر التخصص', doctor:'اختر الطبيب', slots:'اختر موعد الكشف', details:'بيانات المريض', back:'رجوع', close:'إغلاق', loading:'جاري التحميل…', empty:'لا توجد بيانات متاحة حاليًا.', noSlots:'لا توجد مواعيد متاحة', retry:'إعادة المحاولة', error:'تعذر إتمام الطلب. حاول مرة أخرى.', conflict:'الموعد لم يعد متاحًا. اختر موعدًا آخر.', morning:'صباحًا', afternoon:'بعد الظهر', evening:'مساءً', minutes:'دقيقة', fee:'رسوم الكشف', for:'الحجز لـ', self:'نفسي', visit:'نوع الزيارة', first:'كشف أول', follow:'متابعة', firstName:'الاسم الأول', lastName:'اسم العائلة', gender:'النوع', select:'اختر', female:'أنثى', male:'ذكر', other:'آخر', undisclosed:'عدم الإفصاح', dob:'تاريخ الميلاد', mobile:'رقم الهاتف', email:'البريد الإلكتروني (اختياري)', channel:'قناة الطلب', portal:'البوابة الإلكترونية', sponsored:'هل توجد جهة رعاية؟', yes:'نعم', no:'لا', sponsor:'جهة الرعاية', confirm:'تأكيد الحجز', success:'تم تسجيل الموعد بنجاح', moved:'تم تغيير الموعد', cancel:'إلغاء الموعد', cancelled:'تم إلغاء الموعد', reschedule:'تغيير الموعد', cancelQuestion:'هل تريد إلغاء الموعد؟', changing:'تغيير موعد قائم', pending:'بانتظار تأكيد الطبيب', confirmed:'مؤكد', checked:'تم تسجيل الوصول', completed:'مكتمل', noshow:'لم يحضر', language:'English', held:'تم حجز الموعد مؤقتًا. أكمل البيانات لتأكيده.', profileError:'تعذر تحديد ملف المريض.', date:'تاريخ ووقت الكشف'},
  en: {title:'Clinic appointments',book:'Book appointment',mine:'My appointments',branch:'Choose a branch',specialty:'Choose a specialty',doctor:'Choose a doctor',slots:'Choose a clinic time',details:'Patient details',back:'Back',close:'Close',loading:'Loading…',empty:'No information is available yet.',noSlots:'No slots available',retry:'Try again',error:'Unable to complete the request. Please try again.',conflict:'This slot is no longer available. Choose another time.',morning:'Morning',afternoon:'Afternoon',evening:'Evening',minutes:'min',fee:'Consultation fee',for:'Booking for',self:'Myself',visit:'Visit type',first:'First visit',follow:'Follow-up',firstName:'First name',lastName:'Last name',gender:'Gender',select:'Select',female:'Female',male:'Male',other:'Other',undisclosed:'Undisclosed',dob:'Date of birth',mobile:'Mobile number',email:'Email (optional)',channel:'Request channel',portal:'Patient portal',sponsored:'Sponsored visit?',yes:'Yes',no:'No',sponsor:'Sponsor',confirm:'Confirm appointment',success:'Appointment booked successfully',moved:'Appointment rescheduled',cancel:'Cancel appointment',cancelled:'Appointment cancelled',reschedule:'Reschedule',cancelQuestion:'Cancel this appointment?',changing:'Rescheduling an existing appointment',pending:'Awaiting doctor confirmation',confirmed:'Confirmed',checked:'Checked in',completed:'Completed',noshow:'No show',language:'العربية',held:'Slot temporarily reserved. Complete the details to confirm.',profileError:'Unable to resolve the patient profile.',date:'Clinic date and time'}
};
const statusKey = {PENDING:'pending',CONFIRMED:'confirmed',CHECKED_IN:'checked',COMPLETED:'completed',CANCELLED:'cancelled',NO_SHOW:'noshow'};
const name = (row,lang) => row?.[lang==='ar'?'nameAr':'nameEn'] || row?.nameEn || row?.nameAr || '';
const money = (value,currency,lang) => new Intl.NumberFormat(lang,{style:'currency',currency}).format(Number(value));
const dateText = (date,lang) => new Intl.DateTimeFormat(lang,{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'}).format(new Date(date+'T00:00:00Z'));
const timeText = (value,lang,timezone) => new Intl.DateTimeFormat(lang,{hour:'numeric',minute:'2-digit',timeZone:timezone}).format(new Date(value));
const scheduleTime = (minute,lang) => timeText(Date.UTC(2000,0,1,0,minute),lang,'UTC');
const weekText = (weekday,lang) => new Intl.DateTimeFormat(lang,{weekday:'long',timeZone:'UTC'}).format(new Date(Date.UTC(2024,0,weekday)));
const safeImage = url => typeof url==='string' && (url.startsWith('/') && !url.startsWith('//') || /^https:\/\//i.test(url)) ? url : null;

function SlotDialog({doctor,branch,slots,dates,t,lang,busy,error,onClose,onHold}) {
  const dialog = useRef(null);
  const [date,setDate] = useState(dates[0] || '');
  useEffect(() => { dialog.current?.showModal(); },[]);
  const list = slots.filter(slot=>dayInZone(slot.startAt,branch.timezone)===date);
  return <dialog ref={dialog} className="booking-dialog" dir={lang==='ar'?'rtl':'ltr'} lang={lang} onCancel={e=>{e.preventDefault();if(!busy)onClose();}}>
    <header className="booking-flex"><div><h2>{t.slots}</h2><p>{name(doctor,lang)}</p></div><button className="ghost" disabled={busy} onClick={onClose}>{t.close}</button></header>
    {error&&<p role="alert" className="error">{t[error]}</p>}<div className="booking-date-tabs" aria-label={t.date}>{dates.map(d=><button type="button" key={d} className={d===date?'':'secondary'} aria-pressed={d===date} disabled={busy} onClick={()=>setDate(d)}>{dateText(d,lang)}</button>)}</div>
    {!dates.length && <p className="empty">{t.noSlots}</p>}
    {date && [t.morning,t.afternoon,t.evening].map((label,index)=><section key={index} className="booking-time-group"><h3>{label}</h3><div className="booking-slot-grid">{list.filter(s=>slotGroup(s.startAt,branch.timezone)===index).map(s=><button className="secondary" disabled={busy} key={s.id} onClick={()=>onHold(s)}>{timeText(s.startAt,lang,branch.timezone)}<small>{s.slotMinutes} {t.minutes}</small></button>)}</div>{!list.some(s=>slotGroup(s.startAt,branch.timezone)===index)&&<p className="empty">{t.noSlots}</p>}</section>)}
  </dialog>;
}

export function BookingPage({api,user}) {
  const [lang,setLang]=useState('ar'), t={...copy[lang],...doctorCopy[lang]};
  const [doctorAccess,setDoctorAccess]=useState(false),[doctorRows,setDoctorRows]=useState([]);
  const [view,setView]=useState('book'), [step,setStep]=useState('branch');
  const [branches,setBranches]=useState([]), [profiles,setProfiles]=useState([]), [specialties,setSpecialties]=useState([]), [doctors,setDoctors]=useState([]);
  const [branch,setBranch]=useState(null), [specialty,setSpecialty]=useState(null), [doctor,setDoctor]=useState(null);
  const [slots,setSlots]=useState([]), [dates,setDates]=useState([]), [modal,setModal]=useState(false), [hold,setHold]=useState(null), [slot,setSlot]=useState(null);
  const [sponsors,setSponsors]=useState([]), [sponsored,setSponsored]=useState(false), [appointments,setAppointments]=useState([]), [changing,setChanging]=useState(null);
  const [busy,setBusy]=useState(false), [error,setError]=useState(''), [notice,setNotice]=useState('');
  const locked=useRef(false);
  const [selectedProfileId,setSelectedProfileId]=useState('self');
  const profile=profiles.find(p=>p.id===selectedProfileId);
  const profileOptions=profile?.primary ? {} : {patientProfile:profile?.id};
  const base=branch ? '/clinics/'+branch.tenantId : '';
  const task=async fn=>{if(locked.current)return;locked.current=true;setBusy(true);setError('');try{await fn();}catch(e){setError(e.status===409?'conflict':e.status===403&&view==='doctor'?'mfa':'error');}finally{locked.current=false;setBusy(false);}};
  const load=()=>task(async()=>{const [b,p,a]=await Promise.all([api('/clinics/branches'),api('/me/dependents'),api('/clinics/doctor-access')]);setBranches(b);setProfiles([{id:"self",primary:true,name:user?.name||""},...p.map(d=>({id:d.id,name:d.fullName,dateOfBirth:d.birthDate}))]);setDoctorAccess(a.enabled);});
  useEffect(()=>{load();},[api]);
  const reset=()=>{setStep('branch');setBranch(null);setSpecialty(null);setDoctor(null);setHold(null);setModal(false);setSponsored(false);setError('');};
  const list=async()=>{const entries=await api('/clinics/my-appointments',profileOptions);setAppointments(entries);};
  const openDoctor=()=>{setDoctorRows([]);setView('doctor');task(async()=>{try{setDoctorRows(await api('/clinics/doctor-appointments'));}catch(e){if(e.status===403){setError('mfa');return;}throw e;}});};
  const confirmDoctor=a=>task(async()=>{await api('/clinics/'+a.tenantId+'/appointments/'+a.id+'/doctor-confirm',{body:{}});setDoctorRows(await api('/clinics/doctor-appointments'));});
  const showMine=()=>task(async()=>{await list();setView('mine');setChanging(null);reset();});
  const chooseBranch=b=>task(async()=>{const rows=await api('/clinics/'+b.tenantId+'/branches/'+b.id+'/specialties');setBranch(b);setSpecialties(rows);setStep('specialty');});
  const chooseSpecialty=s=>task(async()=>{const rows=await api(base+'/specialties/'+s.id+'/doctors');setSpecialty(s);setDoctors(rows);setStep('doctor');});
  async function fetchSlots(d) {
    const from=branch.clinicToday||dayInZone(Date.now(),branch.timezone);
    const [rows,options]=await Promise.all([api(base+'/doctors/'+d.id+'/slots?'+new URLSearchParams({specialtyId:specialty.id,from,to:addDays(from,34)})),api(base+'/sponsors')]);
    setSlots(rows);setDates(clinicDays(from,d.schedules));setSponsors(options);setDoctor(d);setModal(true);
  }
  const chooseSlot=s=>task(async()=>{try{const reservation=await api(base+'/holds',{body:holdBody(s)});setHold(reservation);setSlot(s);setModal(false);setSponsored(false);setStep('details');}catch(e){if(e.status===409){setModal(false);await fetchSlots(doctor);}throw e;}});
  const submit=e=>{e.preventDefault();const body=confirmBody(new FormData(e.currentTarget),hold);task(async()=>{try{await api(base+'/appointments'+(changing?'/'+changing.id+'/reschedule':''),{body,...profileOptions});setNotice(changing?'moved':'success');setChanging(null);reset();setView('mine');await list();}catch(e){if(e.status===409){setHold(null);setStep('doctor');}throw e;}});};
  const change=a=>{reset();setChanging(a);setView('book');setNotice('');};
  const cancel=a=>{if(!window.confirm(t.cancelQuestion))return;task(async()=>{await api('/clinics/'+a.tenantId+'/appointments/'+a.id+'/cancel',{body:{},...profileOptions});setNotice('cancelled');await list();});};
  const active=a=>['PENDING','CONFIRMED'].includes(a.status)&&Date.parse(a.startAt)>Date.now();
  const back=()=>{setError('');if(step==='specialty')setStep('branch');if(step==='doctor')setStep('specialty');if(step==='details'){setHold(null);setStep('doctor');}};
  const branchChoices=changing?branches.filter(b=>b.tenantId===changing.tenantId):branches;
  const field=(key,type='text',props={})=><label>{t[key]}<input name={key==='dob'?'dateOfBirth':key==='mobile'?'contactMobile':key==='email'?'contactEmail':key} type={type} required={key!=='email'} {...props}/></label>;
  return <section className="booking-page" lang={lang} dir={lang==='ar'?'rtl':'ltr'}>
    <header className="booking-flex"><h2 className="booking-title">{t.title}</h2><button className="ghost" disabled={busy} onClick={()=>setLang(lang==='ar'?'en':'ar')}>{t.language}</button></header>
    <nav className="booking-flex"><div className="booking-toggle"><button className={view==='book'?'':'secondary'} disabled={busy} onClick={()=>{reset();setChanging(null);setNotice('');setView('book');}}>{t.book}</button><button className={view==='mine'?'':'secondary'} disabled={busy} onClick={showMine}>{t.mine}</button>{doctorAccess&&<button className={view==='doctor'?'':'secondary'} disabled={busy} onClick={openDoctor}>{t.queue}</button>}</div><label className="booking-profile">{t.for}<select value={selectedProfileId} disabled={busy||step==='details'||modal||view==='doctor'} onChange={e=>{setSelectedProfileId(e.target.value);reset();setChanging(null);setAppointments([]);setView('book');setNotice('');}}>{profiles.map(p=><option key={p.id} value={p.id}>{p.primary?t.self:p.name}</option>)}</select></label></nav>
    {busy&&<p role="status">{t.loading}</p>}{error&&<p className="error" role="alert">{t[error]} <button className="ghost" disabled={busy} onClick={error==='mfa'?()=>location.assign('/v1/auth/login?mode=individual&stepup=1&page=booking'):view==='doctor'?openDoctor:view==='mine'?showMine:step==='branch'?load:()=>setError('')}>{error==='mfa'?t.stepUp:t.retry}</button></p>}
    {notice&&<p className="notice" role="status">{t[notice]}</p>}
    {view==='doctor'?<div className='booking-stack'>{doctorRows.map(a=><article className='panel booking-card' key={a.id}><div className='booking-flex'><strong>{a.firstName} {a.lastName}</strong><span className='booking-status'>{t[statusKey[a.status]]}</span></div><p>{name(a.slot?.schedule?.specialty,lang)} · {name(a.slot?.schedule?.specialty?.branch,lang)}</p><p>{a.localDate} · {a.localTime}</p>{a.status==='PENDING'&&<button disabled={busy||error==='mfa'} onClick={()=>confirmDoctor(a)}>{t.confirmDoctor}</button>}</article>)}{!doctorRows.length&&!busy&&!error&&<p className='empty'>{t.empty}</p>}</div>:view==='mine'?<div className="booking-stack">{!appointments.length&&!busy&&<p className="empty">{t.empty}</p>}{appointments.map(a=>{const s=a.slot?.schedule,b=s?.specialty?.branch;return <article className="panel booking-card" key={a.id}><div className="booking-flex"><h3>{name(s?.doctor,lang)}</h3><span className="booking-status">{t[statusKey[a.status]]}</span></div><p>{name(s?.specialty,lang)} · {name(b,lang)}</p><strong>{new Intl.DateTimeFormat(lang,{dateStyle:'medium',timeStyle:'short',timeZone:b?.timezone||'UTC'}).format(new Date(a.startAt))}</strong>{a.fee!=null&&a.currency&&<p>{t.fee}: {money(a.fee,a.currency,lang)}</p>}{active(a)&&<div className="booking-toggle"><button className="secondary" disabled={busy} onClick={()=>change(a)}>{t.reschedule}</button><button className="ghost" disabled={busy} onClick={()=>cancel(a)}>{t.cancel}</button></div>}</article>;})}</div>:<>
    {changing&&<p className="notice">{t.changing}</p>}
    <div className="booking-flex"><h3>{t[step]}</h3>{step!=='branch'&&<button className="ghost" disabled={busy} onClick={back}>{t.back}</button>}</div>
    {step==='branch'&&<div className="booking-grid">{branchChoices.map(b=><button className="booking-choice" key={b.id} disabled={busy||!profile} onClick={()=>chooseBranch(b)}>{safeImage(b.logoUrl)&&<img src={safeImage(b.logoUrl)} alt="" referrerPolicy="no-referrer"/>}<strong>{name(b,lang)}</strong>{b.hotline&&<small dir="ltr">{b.hotline}</small>}</button>)}{!branchChoices.length&&!busy&&<p className="empty">{t.empty}</p>}</div>}
    {step==='specialty'&&<div className="booking-grid">{specialties.map(s=><button className="booking-choice" key={s.id} disabled={busy} onClick={()=>chooseSpecialty(s)}><strong>{name(s,lang)}</strong></button>)}{!specialties.length&&!busy&&<p className="empty">{t.empty}</p>}</div>}
    {step==='doctor'&&<div className="booking-stack">{doctors.map(d=><article className="panel booking-card" key={d.id}><div className="booking-flex"><div><h3>{name(d,lang)}</h3><p className="muted">{name(specialty,lang)}</p></div>{safeImage(d.photoUrl)&&<img className="booking-avatar" alt="" src={safeImage(d.photoUrl)} referrerPolicy="no-referrer"/>}</div>{(lang==='ar'?d.bioAr:d.bioEn)&&<p>{lang==='ar'?d.bioAr:d.bioEn}</p>}<ul className="booking-schedules">{d.schedules.map(s=><li key={s.id}><strong>{weekText(s.weekday,lang)}</strong> <span dir="auto">{scheduleTime(s.startMinute,lang)} – {scheduleTime(s.endMinute,lang)}</span><small>{s.slotMinutes} {t.minutes}{s.fee!=null&&s.currency?' · '+money(s.fee,s.currency,lang):''}</small></li>)}</ul><button disabled={busy} onClick={()=>task(()=>fetchSlots(d))}>{t.book}</button></article>)}{!doctors.length&&!busy&&<p className="empty">{t.empty}</p>}</div>}
    {step==='details'&&hold&&<div className="panel booking-card"><div className="booking-summary"><strong>{name(doctor,lang)}</strong><span>{name(specialty,lang)} · {name(branch,lang)}</span><span>{dateText(dayInZone(slot.startAt,branch.timezone),lang)} · {timeText(slot.startAt,lang,branch.timezone)} · {slot.slotMinutes} {t.minutes}</span>{slot.fee!=null&&slot.currency&&<span>{t.fee}: {money(slot.fee,slot.currency,lang)}</span>}<span>{t.for}: {profile?.primary?t.self:profile?.name}</span></div><p className="muted">{t.held}</p><form className="booking-form form" onSubmit={submit}>
      <label>{t.visit}<select name="visitType"><option value="FIRST_VISIT">{t.first}</option><option value="FOLLOW_UP">{t.follow}</option></select></label>
      {field('firstName','text',{maxLength:80,autoComplete:'given-name'})}{field('lastName','text',{maxLength:80,autoComplete:'family-name'})}
      <label>{t.gender}<select required name="gender" defaultValue=""><option value="" disabled>{t.select}</option>{[['FEMALE','female'],['MALE','male'],['OTHER','other'],['UNDISCLOSED','undisclosed']].map(([v,k])=><option key={v} value={v}>{t[k]}</option>)}</select></label>
      {field('dob','date',{defaultValue:profile?.dateOfBirth?.slice(0,10)||'',min:'1900-01-01',max:new Date().toISOString().slice(0,10)})}{field('mobile','tel',{pattern:'\\+?[0-9]{7,15}',maxLength:16,dir:'ltr',autoComplete:'tel'})}{field('email','email',{maxLength:254,dir:'ltr',autoComplete:'email'})}
      <label>{t.channel}<input disabled value={t.portal}/></label>
      <label>{t.sponsored}<select name="sponsored" value={sponsored?'yes':'no'} onChange={e=>setSponsored(e.target.value==='yes')}><option value="no">{t.no}</option><option value="yes" disabled={!sponsors.length}>{t.yes}</option></select></label>
      {sponsored&&<label>{t.sponsor}<select name="sponsorId" required defaultValue=""><option value="" disabled>{t.select}</option>{sponsors.map(s=><option key={s.id} value={s.id}>{name(s,lang)}</option>)}</select></label>}
      <button className="booking-submit" disabled={busy||!profile}>{t.confirm}</button>
    </form></div>}
    </>}
    {modal&&<SlotDialog key={doctor.id} doctor={doctor} branch={branch} slots={slots} dates={dates} t={t} lang={lang} busy={busy} error={error} onClose={()=>setModal(false)} onHold={chooseSlot}/>}
  </section>;
}



