import React, { useEffect, useState } from 'react';
import { Activity, SectionTitle } from './workspace.jsx';

const types = {
  HELP: 'دعم الحساب',
  CORRECTION: 'تصحيح بيانات',
  DELETION: 'طلب حذف بيانات',
  QUOTA_INCREASE: 'طلب زيادة أسئلة الذكاء الاصطناعي',
};
const states = { OPEN: 'مفتوح', IN_PROGRESS: 'قيد المراجعة', RESOLVED: 'مغلق' };
const date = (value) => new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium' }).format(new Date(value));

function useRows(api, path) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let current = true;
    setRows(null);
    setError(false);
    api(path).then((items) => { if (current) setRows(items); })
      .catch(() => { if (current) setError(true); });
    return () => { current = false; };
  }, [api, path]);
  return [rows, setRows, error];
}

function RowStatus({ rows, error, empty }) {
  if (error) return <p role="alert">تعذّر تحميل البيانات. جرّب تحديث الصفحة.</p>;
  if (!rows) return <p role="status">جاري التحميل…</p>;
  return rows.length ? null : <p>{empty}</p>;
}

export function PublicInformation({ page, Brand }) {
  return <main className="emergency-page">
    <header><Brand /><a className="quiet" href="/">الصفحة الرئيسية</a></header>
    <article className="panel">
      {page === '/privacy' ? <div className="form">
        <h1>خصوصية بياناتك</h1>
        <p>mediTrust بيحفظ بيانات الحساب والعضوية والبنود والمستندات اللي تضيفها لسجلك الصحي.</p>
        <p>إدارة الشركة تستخدم بيانات العضوية لإدارة الأعضاء والدعوات. صاحب الملف هو اللي يختار البنود اللي تظهر في بطاقة الطوارئ، وأي شخص معاه الكود يقدر يفتح الملخص المنشور.</p>
        <p>تقدر توقف مشاركة البطاقة من حسابك، وتنزّل نسخة من بنود السجل بعد التحقق بخطوتين. من الدعم تقدر تطلب تصحيح بيانات أو حذفها عشان يتراجع طلبك.</p>
        <a className="quiet" href="/support">الدعم وطلبات البيانات</a>
      </div> : page === '/support' ? <div className="form">
        <h1>الدعم</h1>
        <p>سجّل الدخول لإرسال طلب مساعدة أو طلب بخصوص بياناتك ومتابعة حالته.</p>
        <a className="button" href="/login?page=support">الدخول لطلبات الدعم</a>
        <a className="quiet" href="/v1/auth/recover">نسيت كلمة المرور؟</a>
        <a className="quiet" href="/privacy">خصوصية بياناتك</a>
      </div> : <div className="form">
        <h1>الصفحة غير موجودة</h1>
        <p>راجع عنوان الرابط أو ارجع للصفحة الرئيسية.</p>
        <a className="button" href="/">العودة للرئيسية</a>
      </div>}
    </article>
  </main>;
}

export function AccountPage({ user, mode, api, run, saving, onName }) {
  return <>
    <SectionTitle title="حسابي والأمان" />
    <div className="two-col">
      <section className="panel">
        <h2>بيانات الحساب</h2>
        <form className="form" onSubmit={(event) => {
          event.preventDefault();
          const displayName = new FormData(event.currentTarget).get('displayName');
          run(async () => onName((await api('/me/account', { body: { displayName } })).displayName));
        }}>
          <label>اسم العرض <input name="displayName" required maxLength={80} defaultValue={user.name ?? ''} /></label>
          <label>بريد الدخول <input type="email" dir="ltr" readOnly value={user.email} /></label>
          <button disabled={saving}>حفظ اسم العرض</button>
        </form>
      </section>
      <section className="panel form">
        <h2>كلمة المرور والجلسات</h2>
        <a className="button secondary" href={`/v1/auth/password?mode=${mode}`}>تغيير كلمة المرور</a>
        <a className="quiet" href="/v1/auth/sessions">عرض جلسات الدخول وإنهاؤها في Keycloak</a>
        <a className="quiet" href="/privacy">خصوصية بياناتك</a>
      </section>
    </div>
  </>;
}

export function SupportPage({ api, run, saving, operator = false, companyEmail }) {
  const path = operator ? '/operations/support' : '/me/support';
  const [rows, setRows, error] = useRows(api, path);
  return <>
    <SectionTitle title={operator ? 'إدارة طلبات الدعم' : 'الدعم وطلبات البيانات'} />
    {!operator && <section className="panel">
      <form className="form" onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const input = Object.fromEntries(new FormData(form));
        run(async () => {
          const row = await api(path, { body: input });
          setRows((previous) => [row, ...(previous ?? [])]);
          form.reset();
        });
      }}>
        <label>نوع الطلب <select name="kind">{Object.entries(types).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>
        <label>وصف الطلب <textarea name="message" required maxLength={1000} rows={4} placeholder="وصف مختصر من غير تفاصيل طبية" /></label>
        <button disabled={saving || rows === null}>إرسال الطلب</button>
        {companyEmail && <a className="quiet" href={`mailto:${companyEmail}`}>التواصل مع دعم الشركة</a>}
      </form>
    </section>}
    <section className="panel">
      <h2>{operator ? 'الطلبات' : 'طلباتي'}</h2>
      <RowStatus rows={rows} error={error} empty="مفيش طلبات لعرضها." />
      {rows?.map((row) => <div className="record" key={row.id}>
        <div>
          <strong>{types[row.kind] || row.kind} · {states[row.status]}</strong>
          <small>
            {date(row.createdAt)} {operator && <><bdi>{row.user.displayName || row.user.email}</bdi> (<bdi dir="ltr">{row.user.email}</bdi>)</>}
            {operator && row.kind === 'QUOTA_INCREASE' && ` · الحد الحالي للأسئلة: ${row.user.dailyQuestionLimit ?? '5 (افتراضي)'}/يوم`}
          </small>
          <p>{row.message}</p>
        </div>
        {operator && <div className="actions">
          {row.kind === 'QUOTA_INCREASE' && row.user?.id && (
            <button type="button" className="secondary" disabled={saving} onClick={() => {
              const input = window.prompt(`تعيين الحد اليومي الجديد للأسئلة للمستخدم ${row.user.email} (0 إلى 1000):`, row.user.dailyQuestionLimit ?? 20);
              if (input === null) return;
              const nextLimit = Number(input.trim());
              if (!Number.isInteger(nextLimit) || nextLimit < 0 || nextLimit > 1000) return;
              run(async () => {
                await api(`/operations/accounts/${row.user.id}/limit`, { body: { dailyQuestionLimit: nextLimit } });
                const updated = await api(`${path}/${row.id}/state`, { body: { status: 'RESOLVED' } });
                setRows((previous) => previous.map((item) => item.id === row.id
                  ? { ...item, ...updated, user: { ...item.user, dailyQuestionLimit: nextLimit } }
                  : item));
              });
            }}>تعديل حد الأسئلة وإغلاق</button>
          )}
          <label>الحالة <select value={row.status} disabled={saving} onChange={(event) => {
            const status = event.target.value;
            run(async () => {
              const updated = await api(`${path}/${row.id}/state`, { body: { status } });
              setRows((previous) => previous.map((item) => item.id === row.id ? { ...item, ...updated } : item));
            });
          }}>{Object.entries(states).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>
        </div>}
      </div>)}
      {operator && <a className="quiet" href="/v1/auth/login?mode=operations">إعادة التحقق بخطوتين</a>}
    </section>
  </>;
}

export function PlatformAccounts({ api, run, saving, currentUserId }) {
  const [query, setQuery] = useState('');
  const [rows, setRows, error] = useRows(api, `/operations/accounts?${new URLSearchParams({ q: query })}`);
  const [companies] = useRows(api, '/operations/companies');
  const [policy, setPolicy] = useRows(api, '/operations/policy');
  const [activateCompany, setActivateCompany] = useState({});
  const [activateRole, setActivateRole] = useState({});
  const activeCompanies = (companies ?? []).filter((c) => c.status === 'ACTIVE');
  const guestRows = (rows ?? []).filter((r) => r.isGuest);
  return <>
    <SectionTitle title="إدارة الحسابات والأفراد" detail="أضف أفرادًا جددًا وتحكم في حالة وصلاحية وحد الرفع اليومي لكل الحسابات." />
    <section className="panel">
      <h2>الحدود اليومية الافتراضية</h2>
      <form className="filter-form" onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const docLimit = Number(data.get('defaultDailyDocumentLimit'));
        const qLimit = Number(data.get('defaultDailyQuestionLimit'));
        if (!Number.isInteger(docLimit) || docLimit < 0 || docLimit > 1000) return;
        if (!Number.isInteger(qLimit) || qLimit < 0 || qLimit > 1000) return;
        run(async () => setPolicy(await api('/operations/policy', { body: { defaultDailyDocumentLimit: docLimit, defaultDailyQuestionLimit: qLimit } })));
      }}>
        <label>عدد الملفات يوميًا لكل فرد
          <input name="defaultDailyDocumentLimit" type="number" min={0} max={1000} required key={`d-${policy?.defaultDailyDocumentLimit}`} defaultValue={policy?.defaultDailyDocumentLimit ?? 5} />
        </label>
        <label>عدد أسئلة Gemini يوميًا لكل فرد
          <input name="defaultDailyQuestionLimit" type="number" min={0} max={1000} required key={`q-${policy?.defaultDailyQuestionLimit}`} defaultValue={policy?.defaultDailyQuestionLimit ?? 5} />
        </label>
        <button disabled={saving || !policy}>حفظ الحدود الافتراضية</button>
      </form>
    </section>
    {guestRows.length > 0 && (
      <section className="panel" style={{ border: '2px solid #163569', background: '#f5f9ff' }}>
        <h2>حسابات الضيوف بانتظار التفعيل ({guestRows.length})</h2>
        <p className="muted">مستخدمون سجّلوا بحساب Gmail كضيوف. اختر الشركة واضغط «تفعيل وربط» ليصلهم إشعار وإيميل فوري.</p>
        {guestRows.map((guest) => {
          const selectedCo = activateCompany[guest.id] ?? activeCompanies[0]?.id ?? '';
          const selectedRole = activateRole[guest.id] ?? 'MEMBER';
          return (
            <div className="record" key={guest.id} style={{ flexWrap: 'wrap', gap: '0.6rem' }}>
              <div>
                <strong><bdi>{guest.displayName || guest.email}</bdi></strong>
                <small><bdi dir="ltr">{guest.email}</bdi> · ضيف بانتظار التفعيل · {date(guest.createdAt)}</small>
              </div>
              <div className="actions" style={{ flexWrap: 'wrap' }}>
                <select
                  value={selectedCo}
                  onChange={(e) => setActivateCompany((p) => ({ ...p, [guest.id]: e.target.value }))}
                >
                  {activeCompanies.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
                <select
                  value={selectedRole}
                  onChange={(e) => setActivateRole((p) => ({ ...p, [guest.id]: e.target.value }))}
                >
                  <option value="MEMBER">عضو مشترك</option>
                  <option value="CALL_CENTER">موظف كول سنتر</option>
                  <option value="DOCTOR">طبيب (خيار إضافي)</option>
                  <option value="ADMIN">مسؤول شركة</option>
                </select>
                <button
                  disabled={saving || !selectedCo}
                  onClick={() => run(async () => {
                    const updated = await api(`/operations/accounts/${guest.id}/activate`, {
                      body: { companyId: selectedCo, role: selectedRole },
                    });
                    setRows((prev) => prev?.map((item) => item.id === guest.id ? updated : item));
                  })}
                >
                  تفعيل وربط بالشركة ✓
                </button>
              </div>
            </div>
          );
        })}
      </section>
    )}
    <section className="panel">
      <h2>إضافة فرد جديد</h2>
      <form className="form" onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = Object.fromEntries(new FormData(form));
        const body = {
          email: data.email,
          ...(data.displayName?.trim() ? { displayName: data.displayName.trim() } : {}),
          platformRole: data.platformRole || 'USER',
          ...(data.dailyDocumentLimit?.trim() ? { dailyDocumentLimit: Number(data.dailyDocumentLimit) } : {}),
          ...(data.dailyQuestionLimit?.trim() ? { dailyQuestionLimit: Number(data.dailyQuestionLimit) } : {}),
          ...(data.companyId ? { companyId: data.companyId, companyRole: data.companyRole || 'MEMBER' } : {}),
        };
        run(async () => {
          const created = await api('/operations/accounts', { body });
          setRows((previous) => [created, ...(previous ?? [])]);
          form.reset();
        });
      }}>
        <div className="two-col">
          <label>البريد الإلكتروني <input name="email" type="email" dir="ltr" required maxLength={254} placeholder="person@example.com" /></label>
          <label>الاسم (اختياري) <input name="displayName" maxLength={80} placeholder="الاسم الكامل" /></label>
        </div>
        <div className="two-col">
          <label>صلاحية المنصة <select name="platformRole" defaultValue="USER">
            <option value="USER">مستخدم (فرد)</option>
            <option value="OPERATOR">أدمن المنصة</option>
          </select></label>
          <label>ربط بشركة (اختياري) <select name="companyId" defaultValue="">
            <option value="">بدون شركة</option>
            {companies?.filter((c) => c.status === 'ACTIVE').map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></label>
        </div>
        <div className="two-col">
          <label>الدور في الشركة / المستشفى (عند اختيار جهة) <select name="companyRole" defaultValue="MEMBER">
            <option value="MEMBER">عضو (فرد)</option>
            <option value="CALL_CENTER">موظف كول سنتر</option>
            <option value="DOCTOR">طبيب (خيار إضافي / مستشفى)</option>
            <option value="ADMIN">مسؤول جهة</option>
          </select></label>
          <label>حد الملفات اليومي (اختياري) <input name="dailyDocumentLimit" type="number" min={0} max={1000} placeholder={`الافتراضي (${policy?.defaultDailyDocumentLimit ?? 5})`} /></label>
        </div>
        <label>حد أسئلة الذكاء الاصطناعي اليومي (اختياري) <input name="dailyQuestionLimit" type="number" min={0} max={1000} placeholder={`الافتراضي (${policy?.defaultDailyQuestionLimit ?? 5})`} /></label>
        <button disabled={saving}>إضافة الحساب</button>
      </form>
    </section>
    <section className="panel">
      <h2>جميع الحسابات</h2>
      <form className="filter-form" onSubmit={(event) => { event.preventDefault(); setQuery(new FormData(event.currentTarget).get('q').trim()); }}>
        <label>البريد أو اسم العرض <input name="q" maxLength={120} type="search" /></label>
        <button>بحث</button>
      </form>
      <RowStatus rows={rows} error={error} empty="مفيش حسابات مطابقة." />
      {rows?.map((row) => <div className="record" key={row.id}>
        <div>
          <strong><bdi>{row.displayName || row.email}</bdi></strong>
          <small>
            <bdi>{row.email}</bdi> · {row.platformRole === 'OPERATOR' ? 'أدمن المنصة' : row.isGuest ? 'ضيف · بانتظار التفعيل' : 'مشترك مفعّل'} · {row.disabledAt ? 'موقوف' : row.pending ? 'بانتظار أول دخول' : 'نشط'} · ملفات: {row.dailyDocumentLimit !== null && row.dailyDocumentLimit !== undefined ? `${row.dailyDocumentLimit}/يوم (مخصص)` : `${policy?.defaultDailyDocumentLimit ?? 5}/يوم (افتراضي)`} · أسئلة: {row.dailyQuestionLimit !== null && row.dailyQuestionLimit !== undefined ? `${row.dailyQuestionLimit}/يوم (مخصص)` : `${policy?.defaultDailyQuestionLimit ?? 5}/يوم (افتراضي)`}
            {row.memberships?.length ? ` · ${row.memberships.map((m) => `${m.companyName} (${m.role === 'ADMIN' ? 'مسؤول' : m.role === 'CALL_CENTER' ? 'كول سنتر' : m.role === 'DOCTOR' ? 'طبيب' : 'عضو'})`).join('، ')}` : ''}
          </small>
        </div>
        <div className="actions">
          <button className="secondary" disabled={saving} onClick={() => {
            const input = window.prompt('أدخل الحد اليومي للملفات (0 إلى 1000) أو اتركه فارغًا للافتراضي:', row.dailyDocumentLimit ?? '');
            if (input === null) return;
            const trimmed = input.trim();
            const nextLimit = trimmed === '' ? null : Number(trimmed);
            if (nextLimit !== null && (!Number.isInteger(nextLimit) || nextLimit < 0 || nextLimit > 1000)) return;
            run(async () => {
              const updated = await api(`/operations/accounts/${row.id}/limit`, { body: { dailyDocumentLimit: nextLimit } });
              setRows((previous) => previous?.map((item) => item.id === row.id ? updated : item));
            });
          }}>حد الملفات</button>
          <button className="secondary" disabled={saving} onClick={() => {
            const input = window.prompt('أدخل الحد اليومي لأسئلة الذكاء الاصطناعي (0 إلى 1000) أو اتركه فارغًا للافتراضي:', row.dailyQuestionLimit ?? '');
            if (input === null) return;
            const trimmed = input.trim();
            const nextLimit = trimmed === '' ? null : Number(trimmed);
            if (nextLimit !== null && (!Number.isInteger(nextLimit) || nextLimit < 0 || nextLimit > 1000)) return;
            run(async () => {
              const updated = await api(`/operations/accounts/${row.id}/limit`, { body: { dailyQuestionLimit: nextLimit } });
              setRows((previous) => previous?.map((item) => item.id === row.id ? updated : item));
            });
          }}>حد الأسئلة</button>
          {row.id !== currentUserId && <>
            <button className="secondary" disabled={saving} onClick={() => {
              const nextRole = row.platformRole === 'OPERATOR' ? 'USER' : 'OPERATOR';
              run(async () => {
                const updated = await api(`/operations/accounts/${row.id}/role`, { body: { platformRole: nextRole } });
                setRows((previous) => previous?.map((item) => item.id === row.id ? updated : item));
              });
            }}>{row.platformRole === 'OPERATOR' ? 'تحويل لفرد' : 'ترقية لأدمن'}</button>
            <button className="secondary" disabled={saving} onClick={() => {
              const disabled = !row.disabledAt;
              if (disabled && !window.confirm('إيقاف الحساب وإنهاء صلاحية دخوله الحالية؟')) return;
              run(async () => {
                const updated = await api(`/operations/accounts/${row.id}/state`, { body: { disabled } });
                setRows((previous) => previous?.map((item) => item.id === row.id ? updated : item));
              });
            }}>{row.disabledAt ? 'إعادة التفعيل' : 'إيقاف الحساب'}</button>
          </>}
        </div>
      </div>)}
      <a className="quiet" href="/v1/auth/login?mode=operations">إعادة التحقق بخطوتين</a>
    </section>
  </>;
}

const modelTargets = { SERVER_OCR: 'موديل قراءة مستندات (خادم)', MOBILE_GGUF: 'موديل محلي للموبايل (GGUF)' };
const ocrProviders = { local: 'Ollama محلي', openai: 'ChatGPT (OpenAI)', claude: 'Claude (Anthropic)', gemini: 'Google Gemini' };
const defaultModelIdByChoice = {
  gemini: 'gemini-3.5-flash',
  openai: 'gpt-4.1-mini',
  claude: 'claude-sonnet-4-5',
  local: 'qwen2.5vl:7b',
  MOBILE_GGUF: 'qwen3-1.7b-q4.gguf',
};

export function PlatformModels({ api, run, saving }) {
  const [rows, setRows, error] = useRows(api, '/operations/models');
  const [name, setName] = useState('');
  const [target, setTarget] = useState('SERVER_OCR');
  const [provider, setProvider] = useState('gemini');
  const [modelId, setModelId] = useState(defaultModelIdByChoice.gemini);
  const [apiKey, setApiKey] = useState('');
  const [endpointUrl, setEndpointUrl] = useState('');
  const [fileSizeBytes, setFileSizeBytes] = useState('');
  const [sha256, setSha256] = useState('');
  const [isDefault, setIsDefault] = useState(false);
  const [formError, setFormError] = useState(null);
  const [formNeedsMfa, setFormNeedsMfa] = useState(false);
  const [formNotice, setFormNotice] = useState('');

  const handleTargetChange = (nextTarget) => {
    setTarget(nextTarget);
    setFormError(null);
    setFormNeedsMfa(false);
    if (nextTarget === 'MOBILE_GGUF') {
      setModelId(defaultModelIdByChoice.MOBILE_GGUF);
      setApiKey('');
    } else {
      setModelId(defaultModelIdByChoice[provider] || defaultModelIdByChoice.gemini);
      if (provider !== 'local') setEndpointUrl('');
      setFileSizeBytes('');
      setSha256('');
    }
  };

  const handleProviderChange = (nextProvider) => {
    setProvider(nextProvider);
    setFormError(null);
    setFormNeedsMfa(false);
    setModelId(defaultModelIdByChoice[nextProvider] || '');
    if (nextProvider !== 'local') setEndpointUrl('');
    else setApiKey('');
  };

  return <>
    <SectionTitle title="إدارة الموديلز" detail="اختر المزوّد (Google Gemini أو ChatGPT أو Claude أو Ollama محلي أو ملف GGUF للموبايل) وأضف الـ API Key الخاص به." />
    <section className="panel">
      <h2>إضافة موديل جديد</h2>
      {formError && (
        <div className="error" role="alert" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center', marginBottom: '0.75rem' }}>
          <span>{formError}</span>
          {formNeedsMfa && (
            <a className="button secondary" href="/v1/auth/login?mode=operations&stepup=1&page=platform-models">
              إعادة التحقق (MFA) الآن
            </a>
          )}
        </div>
      )}
      {formNotice && <p className="notice" role="status">{formNotice}</p>}
      <form className="form" onSubmit={(event) => {
        event.preventDefault();
        setFormError(null);
        setFormNeedsMfa(false);
        setFormNotice('');

        const cleanName = name.trim();
        let cleanModelId = modelId.trim();
        const cleanApiKey = apiKey.trim();
        const cleanEndpoint = endpointUrl.trim();
        const cleanSize = fileSizeBytes.trim();
        const cleanSha = sha256.trim();

        if (!cleanName) {
          setFormError('أدخل اسم العرض للموديل.');
          return;
        }
        if (!cleanModelId || /\s/.test(cleanModelId)) {
          setFormError('معرّف الموديل (Model ID) مطلوب ويجب ألا يحتوي على مسافات (مثال: gemini-3.5-flash أو gpt-4.1-mini).');
          return;
        }
        if (target === 'MOBILE_GGUF' && !cleanModelId.toLowerCase().endsWith('.gguf')) {
          cleanModelId = `${cleanModelId}.gguf`;
        }
        if (target === 'SERVER_OCR' && provider !== 'local' && cleanApiKey && cleanApiKey.length < 8) {
          setFormError('مفتاح الـ API قصير جدًا (يجب أن يكون 8 أحرف على الأقل).');
          return;
        }

        const body = {
          name: cleanName,
          target,
          ...(target === 'SERVER_OCR' ? { provider } : {}),
          modelId: cleanModelId,
          ...(target === 'SERVER_OCR' && provider !== 'local' && cleanApiKey ? { apiKey: cleanApiKey } : {}),
          ...((target === 'MOBILE_GGUF' || provider === 'local') && cleanEndpoint ? { endpointUrl: cleanEndpoint } : {}),
          ...(target === 'MOBILE_GGUF' && cleanSize ? { fileSizeBytes: cleanSize } : {}),
          ...(target === 'MOBILE_GGUF' && cleanSha ? { sha256: cleanSha } : {}),
          enabled: true,
          isDefault,
        };
        run(async () => {
          try {
            const created = await api('/operations/models', { body });
            setRows((previous) => [created, ...(previous ?? []).map((item) =>
              created.isDefault && item.target === created.target
                ? { ...item, isDefault: false } : item)]);
            setName('');
            setTarget('SERVER_OCR');
            setProvider('gemini');
            setModelId(defaultModelIdByChoice.gemini);
            setApiKey('');
            setEndpointUrl('');
            setFileSizeBytes('');
            setSha256('');
            setIsDefault(false);
            setFormNotice(`تمت إضافة الموديل «${created.name}» بنجاح.`);
          } catch (err) {
            setFormError(err?.message || 'تعذّر إضافة الموديل.');
            setFormNeedsMfa(err?.status === 403);
            throw err;
          }
        });
      }}>
        <div className="two-col">
          <label>اسم العرض <input name="name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} placeholder="مثال: ChatGPT 4.1 Mini أو Claude Sonnet" /></label>
          <label>نوع الموديل <select name="target" value={target} onChange={(e) => handleTargetChange(e.target.value)}>
            <option value="SERVER_OCR">موديل ذكاء اصطناعي (خادم)</option>
            <option value="MOBILE_GGUF">موديل محلي للموبايل (GGUF)</option>
          </select></label>
        </div>
        <div className="two-col">
          {target === 'SERVER_OCR' && <label>المزوّد <select name="provider" value={provider} onChange={(e) => handleProviderChange(e.target.value)}>
            <option value="gemini">Google Gemini</option>
            <option value="openai">ChatGPT (OpenAI)</option>
            <option value="claude">Claude (Anthropic)</option>
            <option value="local">Ollama محلي</option>
          </select></label>}
          <label>{target === 'MOBILE_GGUF' ? 'اسم ملف GGUF' : 'معرّف الموديل (Model ID)'}
            <input name="modelId" value={modelId} onChange={(e) => setModelId(e.target.value)} dir="ltr" required maxLength={200} placeholder={target === 'MOBILE_GGUF' ? 'qwen3-1.7b-q4.gguf' : defaultModelIdByChoice[provider]} />
          </label>
        </div>
        {target === 'SERVER_OCR' && provider !== 'local' && (
          <label>مفتاح API للموديل (API Key)
            <input name="apiKey" type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} dir="ltr" maxLength={500} placeholder="الصق الـ API Key هنا (يُحفظ مشفرًا على الخادم)" />
            {(provider === 'openai' || provider === 'claude') && !apiKey.trim() && (
              <small className="muted">ملاحظة: لتشغيل {ocrProviders[provider]} مباشرة في قراءة الروشتات والأسئلة، يُفضّل لصق الـ API Key هنا.</small>
            )}
          </label>
        )}
        {(target === 'MOBILE_GGUF' || provider === 'local') && (
          <label>{target === 'MOBILE_GGUF' ? 'رابط التنزيل HTTPS (اختياري)' : 'رابط Ollama المحلي (اختياري، مثل http://ollama:11434/api/chat)'}
            <input name="endpointUrl" value={endpointUrl} onChange={(e) => setEndpointUrl(e.target.value)} dir="ltr" maxLength={500} placeholder={target === 'MOBILE_GGUF' ? 'https://...' : 'http://ollama:11434/api/chat'} />
          </label>
        )}
        {target === 'MOBILE_GGUF' && <div className="two-col">
          <label>حجم الملف بالبايت (اختياري) <input name="fileSizeBytes" value={fileSizeBytes} onChange={(e) => setFileSizeBytes(e.target.value)} dir="ltr" placeholder="1282439584" /></label>
          <label>SHA-256 (اختياري) <input name="sha256" value={sha256} onChange={(e) => setSha256(e.target.value)} dir="ltr" maxLength={64} placeholder="64 حرف hex" /></label>
        </div>}
        <label className="check"><input type="checkbox" name="isDefault" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} /> تعيين كموديل افتراضي لهذا النوع</label>
        <div className="actions">
          <button disabled={saving}>إضافة الموديل</button>
          <a className="quiet" href="/v1/auth/login?mode=operations&stepup=1&page=platform-models">تأكيد جلسة الأدمن (MFA)</a>
        </div>
      </form>
    </section>
    <section className="panel">
      <h2>الموديلز المضافة</h2>
      <RowStatus rows={rows} error={error} empty="مفيش موديلز مضافة حاليًا. يتم استخدام إعدادات البيئة الافتراضية." />
      {rows?.map((row) => <div className="record" key={row.id}>
        <div>
          <strong>{row.name} {row.isDefault ? '· افتراضي' : ''}</strong>
          <small>
            {modelTargets[row.target]} {row.provider ? `· ${ocrProviders[row.provider] || row.provider}` : ''} · <bdi dir="ltr">{row.modelId}</bdi> · {row.enabled ? 'مفعّل' : 'معطّل'} {row.target === 'SERVER_OCR' && row.provider !== 'local' ? `· ${row.hasApiKey ? 'API Key محفوظ' : 'يستخدم مفتاح البيئة'}` : ''}
          </small>
        </div>
        <div className="actions">
          {row.target === 'SERVER_OCR' && row.provider !== 'local' && (
            <button className="secondary" disabled={saving} onClick={() => {
              const key = window.prompt('أدخل API Key الجديد (أو اتركه فارغًا لاستخدام مفتاح البيئة):');
              if (key === null) return;
              run(async () => {
                const updated = await api(`/operations/models/${row.id}/key`, { body: { apiKey: key.trim() || null } });
                setRows((previous) => previous?.map((item) => item.id === row.id ? updated : item));
              });
            }}>تحديث API Key</button>
          )}
          <button className="secondary" disabled={saving} onClick={() => run(async () => {
            const updated = await api(`/operations/models/${row.id}/state`, { body: { enabled: !row.enabled } });
            setRows((previous) => previous?.map((item) => item.id === row.id ? updated : item));
          })}>{row.enabled ? 'تعطيل' : 'تفعيل'}</button>
          {!row.isDefault && <button className="secondary" disabled={saving} onClick={() => run(async () => {
            const updated = await api(`/operations/models/${row.id}/state`, { body: { isDefault: true } });
            setRows((previous) => previous?.map((item) => item.id === row.id ? updated
              : (item.target === updated.target ? { ...item, isDefault: false } : item)));
          })}>تعيين كافتراضي</button>}
          <button className="secondary" disabled={saving} onClick={() => {
            if (!window.confirm('حذف هذا الموديل؟')) return;
            run(async () => {
              await api(`/operations/models/${row.id}/delete`, { body: {} });
              setRows((previous) => previous?.filter((item) => item.id !== row.id));
            });
          }}>حذف</button>
        </div>
      </div>)}
    </section>
  </>;
}

export function PlatformCompanies({ api, run, saving, queue, onCompanyActivated, InvitationCode }) {
  const [companies, setCompanies, error] = useRows(api, '/operations/companies');
  const [issued, setIssued] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [details, setDetails] = useState(null);

  const loadDetails = async (companyId) => {
    setSelectedId(companyId);
    setDetails(await api(`/operations/companies/${companyId}`));
  };

  return <>
    <SectionTitle title="إدارة الشركات والمستشفيات" detail="أضف شركات أو مستشفيات، فعّل الطلبات، وأضف مسؤولين وأطباء وأفرادًا لأي جهة." />
    <section className="panel">
      <h2>إضافة شركة أو مستشفى جديد</h2>
      <form className="form" onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = Object.fromEntries(new FormData(form));
        run(async () => {
          const res = await api('/operations/companies', {
            body: {
              name: data.name,
              type: data.type || 'COMPANY',
              adminEmail: data.adminEmail,
              ...(data.portalLabel?.trim() ? { portalLabel: data.portalLabel.trim() } : {}),
              ...(data.supportEmail?.trim() ? { supportEmail: data.supportEmail.trim() } : {}),
              delivery: data.delivery || 'direct',
            },
          });
          setCompanies((previous) => [{ ...res.company, adminCount: data.delivery === 'direct' ? 1 : 0, doctorCount: 0, memberCount: 0 }, ...(previous ?? [])]);
          setIssued(res.invitation?.token ? res.invitation : null);
          form.reset();
        });
      }}>
        <div className="two-col">
          <label>اسم الشركة أو المستشفى <input name="name" required minLength={2} maxLength={120} placeholder="مثال: مستشفى الشفاء أو شركة الرعاية" /></label>
          <label>نوع الجهة <select name="type" defaultValue="COMPANY">
            <option value="COMPANY">شركة / مركز كول سنتر</option>
            <option value="HOSPITAL">مستشفى / عيادة (خيار طبيب إضافي)</option>
          </select></label>
        </div>
        <div className="two-col">
          <label>بريد المسؤول <input name="adminEmail" type="email" dir="ltr" required maxLength={254} placeholder="admin@hospital.com" /></label>
          <label>اسم البوابة (اختياري) <input name="portalLabel" maxLength={100} /></label>
        </div>
        <div className="two-col">
          <label>بريد الدعم (اختياري) <input name="supportEmail" type="email" dir="ltr" maxLength={254} /></label>
          <label>طريقة ربط المسؤول <select name="delivery" defaultValue="direct">
            <option value="direct">ربط مباشر بالبريد الإلكتروني (يفعّل فورًا)</option>
            <option value="manual">إنشاء كود دعوة يدوي</option>
            <option value="email">إرسال دعوة بالبريد</option>
          </select></label>
        </div>
        <button disabled={saving}>إضافة وتفعيل الجهة</button>
      </form>
    </section>

    {queue?.length > 0 && <section className="panel company-panel">
      <h2>طلبات تسجيل الشركات المعلّقة</h2>
      {queue.map((item) => <div className="record" key={item.id}>
        <div><strong>{item.name}</strong><small>{date(item.createdAt)}</small></div>
        <div className="actions">
          <button disabled={saving} onClick={() => run(async () => {
            setIssued(await api(`/operations/companies/${item.id}/activate`, { body: { delivery: 'manual' } }));
            onCompanyActivated?.();
          })}>{item.status === 'ACTIVE' ? 'تجديد كود المسؤول' : 'تفعيل وإنشاء كود'}</button>
          <button className="secondary" disabled={saving} onClick={() => run(async () => {
            await api(`/operations/companies/${item.id}/activate`, { body: { delivery: 'email' } });
            setIssued(null);
            onCompanyActivated?.();
          })}>إرسال بالبريد</button>
        </div>
      </div>)}
    </section>}

    {issued?.token && InvitationCode && <InvitationCode key={issued.id} invitation={issued} onClose={() => setIssued(null)} />}

    <section className="panel">
      <h2>جميع الشركات</h2>
      <RowStatus rows={companies} error={error} empty="لا توجد شركات مسجلة بعد." />
      {companies?.map((company) => <div className="record" key={company.id}>
        <div>
          <strong>{company.name} {company.type === 'HOSPITAL' ? '· مستشفى' : ''}</strong>
          <small>
            {company.status === 'ACTIVE' ? 'مفعّلة' : 'قيد الانتظار'} · مسؤولون: {company.adminCount ?? 0} · كول سنتر: {company.callCenterCount ?? 0} · أطباء: {company.doctorCount ?? 0} · أفراد: {company.memberCount ?? 0}
            {company.joinCode ? <> · كود التسجيل: <strong dir="ltr">{company.joinCode}</strong></> : ''}
          </small>
        </div>
        <div className="actions">
          {company.joinCode && (
            <button type="button" className="ghost" onClick={() => navigator.clipboard?.writeText(company.joinCode)}>نسخ الكود</button>
          )}
          <button type="button" className="ghost" disabled={saving} onClick={() => {
            if (!window.confirm('تجديد كود تسجيل هذه الشركة؟')) return;
            run(async () => {
              const res = await api(`/operations/companies/${company.id}/join-code/rotate`, { body: {} });
              setCompanies((prev) => prev?.map((c) => c.id === company.id ? { ...c, joinCode: res.joinCode } : c));
              if (details?.company?.id === company.id) {
                setDetails((d) => d ? { ...d, company: { ...d.company, joinCode: res.joinCode } } : d);
              }
            });
          }}>تجديد الكود</button>
          <button className="secondary" disabled={saving} onClick={() => run(() => loadDetails(company.id))}>إدارة الأعضاء</button>
        </div>
      </div>)}
    </section>

    {details && selectedId === details.company.id && <section className="panel">
      <h2>أعضاء شركة: {details.company.name}</h2>
      <form className="form" onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = Object.fromEntries(new FormData(form));
        run(async () => {
          const res = await api(`/operations/companies/${details.company.id}/members`, {
            body: { email: data.email, role: data.role, delivery: data.delivery || 'direct' },
          });
          setIssued(res.invitation?.token ? res.invitation : null);
          await loadDetails(details.company.id);
          setCompanies(await api('/operations/companies'));
          form.reset();
        });
      }}>
        <div className="two-col">
          <label>بريد الفرد أو الطبيب أو المسؤول <input name="email" type="email" dir="ltr" required maxLength={254} /></label>
          <label>الدور <select name="role" defaultValue="MEMBER">
            <option value="MEMBER">عضو (فرد)</option>
            <option value="CALL_CENTER">موظف كول سنتر</option>
            <option value="DOCTOR">طبيب (خيار إضافي / مستشفى)</option>
            <option value="ADMIN">مسؤول الجهة</option>
          </select></label>
        </div>
        <label>طريقة الإضافة <select name="delivery" defaultValue="direct">
          <option value="direct">ربط مباشر بالبريد</option>
          <option value="manual">كود دعوة يدوي</option>
          <option value="email">إرسال بالبريد</option>
        </select></label>
        <button disabled={saving}>إضافة للشركة</button>
      </form>
      <h3>العضويات الحالية</h3>
      {!details.memberships.length && <p>لا يوجد أعضاء بعد.</p>}
      {details.memberships.map((m) => <div className="record" key={m.id}>
        <div>
          <strong><bdi>{m.user.displayName || m.user.email}</bdi></strong>
          <small><bdi>{m.user.email}</bdi> · {m.role === 'ADMIN' ? 'مسؤول' : m.role === 'CALL_CENTER' ? 'كول سنتر' : m.role === 'DOCTOR' ? 'طبيب' : 'عضو'} · {m.endedAt ? 'منتهية' : 'نشطة'}</small>
        </div>
        {!m.endedAt && <button className="secondary" disabled={saving} onClick={() => run(async () => {
          await api(`/operations/companies/${details.company.id}/memberships/${m.id}/end`, { body: {} });
          await loadDetails(details.company.id);
          setCompanies(await api('/operations/companies'));
        })}>إنهاء العضوية</button>}
      </div>)}
    </section>}
  </>;
}

export function PlatformActivity({ api }) {
  const [rows, , error] = useRows(api, '/operations/activity');
  return <>
    <SectionTitle title="سجل عمليات المنصة" />
    {rows ? <Activity items={rows} title="العمليات الإدارية الأخيرة" references /> : <RowStatus rows={rows} error={error} />}
  </>;
}
