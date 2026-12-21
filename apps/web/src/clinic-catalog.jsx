import React,{useEffect,useRef,useState} from 'react';
const names=[['nameAr','الاسم بالعربية'],['nameEn','الاسم بالإنجليزية']];
const state=(name,items)=>({name,items});
const toMinute=value=>{const [h,m]=value.split(':').map(Number);return h*60+m;};
function CatalogForm({title,fields,selects=[],checks=[],submit,busy}) {
  const form=useRef(null);
  return <form ref={form} className="panel form" onSubmit={event=>{
    event.preventDefault();const entries=new FormData(event.currentTarget);
    const payload={};for(const [key,,kind] of fields){const value=String(entries.get(key)||'').trim();if(value)payload[key]=kind==='number'?Number(value):value;}
    for(const {name} of selects)payload[name]=String(entries.get(name));
    for(const [name] of checks)payload[name]=entries.has(name);
    submit(payload,()=>form.current?.reset());
  }}>
    <h3>{title}</h3>
    {fields.map(([key,label,kind='text',optional=false])=><label key={key}>{label}<input name={key} type={kind==='number'?'number':kind} required={!optional} step={kind==='number'?1:undefined}/></label>)}
    {selects.map(({name,items})=><label key={name}>{({companyId:'المستشفى',branchId:'الفرع',doctorId:'الطبيب',specialtyId:'التخصص',weekday:'اليوم',doctorUserId:'حساب الطبيب'})[name]}<select name={name} required defaultValue=""><option value="" disabled>اختر</option>{items.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>)}
    {checks.map(([name,label])=><label key={name} className="check"><input name={name} type="checkbox"/>{label}</label>)}
    <button disabled={busy||selects.some(s=>!s.items.length)}>حفظ</button>
  </form>;
}

export function ClinicCatalogPage({api}) {
  const [hospitals,setHospitals]=useState([]),[rows,setRows]=useState([]),[selected,setSelected]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[query,setQuery]=useState(''),[accounts,setAccounts]=useState([]);
  const lock=useRef(false);
  const base='/operations/clinics', tenant=rows.find(r=>r.id===selected);
  const handle=async fn=>{if(lock.current)return;lock.current=true;setBusy(true);setError('');setNotice('');try{await fn();}catch(e){setError(e.status===403?'يتطلب هذا الإجراء صلاحية المسؤول وتحققًا حديثًا.':e.status===409?'البيانات تتعارض مع سجل موجود.':'تعذر حفظ البيانات. راجع الحقول أو الصلاحيات.');}finally{lock.current=false;setBusy(false);}};
  const refresh=async()=>{const [result,available]=await Promise.all([api(base),api(base+'/hospitals')]);setRows(result);setHospitals(available);setSelected(current=>result.some(r=>r.id===current)?current:result[0]?.id||'');};
  useEffect(()=>{handle(refresh);},[api]);
  const create=(path,transform=x=>x)=>(data,reset)=>handle(async()=>{const row=await api(path,{body:transform(data)});reset();await refresh();if(path===base)setSelected(row.id);setNotice('تم الحفظ.');});
  const tenantBase=base+'/'+selected;
  const accountItems=accounts.filter(a=>!a.disabledAt && a.platformRole==='USER' && a.memberships?.some(m=>m.role==='DOCTOR' && m.companyId===tenant?.companyId)).map(a=>[a.id,a.displayName||a.email]);
  const branchItems=tenant?.branches.map(b=>[b.id,b.nameAr])||[];
  const specialtyItems=tenant?.branches.flatMap(b=>b.specialties.map(s=>[s.id,b.nameAr+' · '+s.nameAr]))||[];
  const doctorItems=tenant?.doctors.map(d=>[d.id,d.nameAr])||[];
  return <div className="booking-page" dir="rtl" lang="ar">
    <header className="booking-flex"><h2>إدارة دليل العيادات</h2><button className="ghost" disabled={busy} onClick={()=>handle(refresh)}>تحديث</button></header>
    {error&&<p role="alert" className="error">{error} <a className="button secondary" href="/v1/auth/login?mode=operations&stepup=1&page=clinic-catalog">تحقق مجددًا</a></p>}
    {notice&&<p role="status" className="notice">{notice}</p>}
    <CatalogForm title="إضافة مؤسسة طبية" fields={names} selects={[state('companyId',hospitals.map(h=>[h.id,h.name]))]} checks={[[ 'publicBooking','إتاحة الحجز لجميع المرضى المسجلين' ]]} submit={create(base)} busy={busy}/>
    <section className="panel form"><label>المؤسسة الطبية<select value={selected} disabled={busy} onChange={e=>setSelected(e.target.value)}><option value="">اختر مؤسسة</option>{rows.map(r=><option key={r.id} value={r.id}>{r.nameAr}</option>)}</select></label></section>
    {tenant&&<>
      <section className="panel"><h3>{tenant.nameAr}</h3><p>{tenant.publicBooking?'الحجز متاح للمستخدمين المسجلين':'الحجز خاص — يلزم منح الوصول للحساب'}</p>
      <button className="secondary" disabled={busy} onClick={()=>handle(async()=>{await api(tenantBase+'/visibility',{body:{publicBooking:!tenant.publicBooking}});await refresh();})}>{tenant.publicBooking?'إيقاف الحجز العام':'إتاحة الحجز العام'}</button>
      <ul>{tenant.branches.map(b=><li key={b.id}>{b.nameAr} — {b.timezone}<ul>{b.specialties.map(s=><li key={s.id}>{s.nameAr}</li>)}</ul></li>)}</ul>
      <ul>{tenant.doctors.map(d=><li key={d.id}>{d.nameAr} · {d.schedules.length} جداول</li>)}</ul>
      <p>جهات الرعاية: {tenant.sponsors.length} · الحسابات المصرح لها: {tenant.access.filter(a=>a.active).length}</p></section>
      <div className="two-col">
        <CatalogForm title="إضافة فرع" fields={[...names,['timezone','المنطقة الزمنية (IANA)'],['hotline','الخط الساخن','tel',true],['logoUrl','رابط الشعار HTTPS','url',true]]} submit={create(tenantBase+'/branches')} busy={busy}/>
        <CatalogForm title="إضافة تخصص" fields={names} selects={[state('branchId',branchItems)]} submit={create(tenantBase+'/specialties')} busy={busy}/>
      </div>
      <section className="panel form"><h3>البحث عن حساب موجود</h3><form className="filter-form" onSubmit={e=>{e.preventDefault();handle(async()=>setAccounts(await api('/operations/accounts?'+new URLSearchParams({q:query.trim()}))));}}><label>البريد الإلكتروني أو الاسم<input value={query} onChange={e=>setQuery(e.target.value)} required minLength={2}/></label><button disabled={busy}>بحث</button></form>
        {accounts.map(a=><div key={a.id} className="record"><div><strong>{a.displayName||a.email}</strong><small dir="ltr">{a.id}</small></div></div>)}
      </section>
      <div className="two-col">
        <CatalogForm title="إضافة طبيب للدليل" fields={[...names,['bioAr','نبذة عربية','text',true],['bioEn','نبذة إنجليزية','text',true],['photoUrl','رابط الصورة HTTPS','url',true]]} selects={[state('doctorUserId',accountItems)]} submit={create(tenantBase+'/doctors')} busy={busy}/>
        <CatalogForm title="إضافة جدول عيادة" fields={[[ 'startMinute','بداية العمل','time' ],['endMinute','انتهاء العمل','time'],['slotMinutes','مدة الكشف بالدقائق','number'],['fee','رسوم الكشف','text',true],['currency','رمز العملة من ثلاثة حروف','text',true]]} selects={[state('doctorId',doctorItems),state('specialtyId',specialtyItems),state('weekday', ['الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت','الأحد'].map((d,i)=>[String(i+1),d]))]} submit={create(tenantBase+'/schedules',x=>({...x,weekday:Number(x.weekday),startMinute:toMinute(x.startMinute),endMinute:toMinute(x.endMinute)||1440}))} busy={busy}/>
        <CatalogForm title="إضافة جهة رعاية" fields={names} submit={create(tenantBase+'/sponsors')} busy={busy}/>
        <CatalogForm title="منح أو سحب حق الحجز الخاص" fields={[[ 'userId','معرّف الحساب UUID' ]]} checks={[[ 'active','منح صلاحية الوصول (إلغاء التحديد لسحبها)' ]]} submit={create(tenantBase+'/access')} busy={busy}/>
      </div>
    </>}
  </div>;
}

