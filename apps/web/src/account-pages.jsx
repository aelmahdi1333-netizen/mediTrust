import React, { useEffect, useState } from 'react';
import { DEFAULT_PRIVACY_CONFIG } from './privacy-config.js';
import { actionNames, Activity, SectionTitle } from './workspace.jsx';

const types = {
  HELP: 'دعم الحساب',
  CORRECTION: 'تصحيح بيانات',
  DELETION: 'طلب حذف بيانات',
  QUOTA_INCREASE: 'طلب زيادة أسئلة الذكاء الاصطناعي',
};
const states = { OPEN: 'مفتوح', IN_PROGRESS: 'قيد المراجعة', RESOLVED: 'مغلق' };
const date = (value) => {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
};
const dateTimeFmt = (value) => {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return `${date(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

function TypedConfirmDialog({ title, detail, expectedText, confirmLabel, busy, onConfirm, onCancel }) {
  const [typed, setTyped] = useState('');
  const matched = typed.trim() === expectedText.trim();
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="typed-confirm-title"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 60,
        display: 'grid',
        placeItems: 'center',
        padding: '1rem',
        background: 'rgba(16, 38, 50, 0.45)',
      }}
    >
      <section className="panel" style={{ width: 'min(480px, 100%)', margin: 0 }}>
        <h2 id="typed-confirm-title">{title}</h2>
        <p className="muted" style={{ margin: '0.5rem 0 0.85rem' }}>{detail}</p>
        <form
          className="form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!matched || busy) return;
            onConfirm();
          }}
        >
          <label>
            للتأكيد، اكتب النص التالي بدقة: <strong dir="ltr">{expectedText}</strong>
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              dir="ltr"
              autoFocus
              autoComplete="off"
              placeholder={expectedText}
            />
          </label>
          <div className="actions">
            <button type="submit" disabled={!matched || busy}>
              {busy ? 'جاري التنفيذ…' : confirmLabel}
            </button>
            <button type="button" className="ghost" disabled={busy} onClick={onCancel}>
              إلغاء
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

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
  const [contactSent, setContactSent] = useState(false);
  const [privacyCfg, setPrivacyCfg] = useState(DEFAULT_PRIVACY_CONFIG);
  const supportEmail = 'support@meditrust.eg';
  useEffect(() => {
    if (page !== '/privacy') return;
    fetch('/v1/privacy-config')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => { if (data?.retention) setPrivacyCfg(data); })
      .catch(() => undefined);
  }, [page]);
  return <main className="emergency-page">
    <header><Brand /><a className="quiet" href="/">الصفحة الرئيسية</a></header>
    <article className="panel">
      {page === '/privacy' ? <div className="form">
        <h1>سياسة الخصوصية وحماية البيانات</h1>
        {privacyCfg.dataController && (
          <p><strong>متحكّم البيانات (Data Controller):</strong> <bdi>{privacyCfg.dataController}</bdi></p>
        )}
        {privacyCfg.privacyContact && (
          <p><strong>جهة التواصل للخصوصية:</strong> <a className="quiet" href={`mailto:${privacyCfg.privacyContact}`} dir="ltr">{privacyCfg.privacyContact}</a></p>
        )}
        <h2>البيانات التي نعالجها</h2>
        <p>يحفظ mediTrust بيانات الحساب والعضوية والبنود والمستندات التي تضيفها إلى سجلك الصحي. وتستخدم إدارة الشركة بيانات العضوية لإدارة الأعضاء والدعوات دون الاطلاع على ملفك الطبي الشخصي.</p>
        <h2>مدد الاحتفاظ بالبيانات</h2>
        <ul>
          <li>{privacyCfg.retention.medicalRecordsAndDocuments.labelAr}</li>
          <li>{privacyCfg.retention.auditLog.labelAr}</li>
          <li>{privacyCfg.retention.authAndSessionLogs.labelAr}</li>
          <li>{privacyCfg.retention.supportTickets.labelAr}</li>
          <li>{privacyCfg.retention.accountDeletion.labelAr}</li>
        </ul>
        <h2>معالجو البيانات الفرعيون</h2>
        <ul>
          {(privacyCfg.subProcessors || []).map((sp, idx) => <li key={idx}>{sp.roleAr}</li>)}
        </ul>
        <h2>حقوقك وطلب حذف الحساب</h2>
        <p>يمكنك إيقاف مشاركة بطاقة الطوارئ في أي وقت، وتنزيل نسخة كاملة من سجلك الطبي بعد التحقق بخطوتين (MFA)، وطلب تصحيح البيانات أو حذف الحساب خلال مهلة استجابة لا تتجاوز <strong>{privacyCfg.deletionSlaDays} يوماً</strong> مع تأكيد عند تقديم الطلب وعند إتمام الحذف.</p>
        <a className="quiet" href="/support">الدعم وطلبات البيانات</a>
      </div> : page === '/support' ? <div className="form">
        <h1>الدعم والتواصل</h1>
        <p>يمكنك التواصل مع فريق دعم mediTrust مباشرة عبر البريد الإلكتروني أو النموذج أدناه دون الحاجة لتسجيل الدخول، أو تسجيل الدخول لمتابعة تذاكر الدعم الخاصة بحسابك.</p>
        <div style={{ padding: '0.75rem 0.9rem', borderRadius: '10px', background: '#f4f7fc', border: '1px solid var(--line)' }}>
          <strong>البريد الإلكتروني المباشر للدعم: </strong>
          <a className="quiet" href={`mailto:${supportEmail}`} dir="ltr">{supportEmail}</a>
        </div>
        {contactSent ? (
          <p className="notice" role="status">
            تم فتح رسالة البريد الإلكتروني الجاهزة للإرسال إلى <bdi dir="ltr">{supportEmail}</bdi>. إذا لم يُفتح تطبيق البريد تلقائيًا، يمكنك مراسلتنا مباشرة على نفس العنوان.
          </p>
        ) : (
          <form
            className="form"
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              const senderName = String(data.get('name') || '').trim();
              const senderEmail = String(data.get('email') || '').trim();
              const subject = String(data.get('subject') || 'استفسار دعم mediTrust').trim();
              const message = String(data.get('message') || '').trim();
              const body = `الاسم: ${senderName}\nالبريد الإلكتروني: ${senderEmail}\n\n${message}`;
              window.location.href = `mailto:${supportEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
              setContactSent(true);
            }}
          >
            <div className="two-col">
              <label>الاسم <input name="name" required maxLength={80} placeholder="الاسم الكامل" /></label>
              <label>البريد الإلكتروني <input name="email" type="email" dir="ltr" required maxLength={254} placeholder="name@example.com" /></label>
            </div>
            <label>موضوع الرسالة <input name="subject" required maxLength={120} placeholder="مثال: استفسار حول الحساب أو الشركات" /></label>
            <label>تفاصيل الرسالة <textarea name="message" required maxLength={1000} rows={4} placeholder="اكتب رسالتك باختصار دون إرفاق بيانات طبية حساسة" /></label>
            <div className="actions">
              <button type="submit">إرسال رسالة للدعم</button>
              <a className="button secondary" href="/v1/auth/login?page=support">الدخول لمتابعة طلبات الدعم</a>
            </div>
          </form>
        )}
        <div className="actions" style={{ marginTop: '0.5rem' }}>
          <a className="quiet" href="/v1/auth/recover">نسيت كلمة المرور؟</a>
          <a className="quiet" href="/privacy">خصوصية بياناتك</a>
        </div>
      </div> : <div className="form">
        <h1>الصفحة غير موجودة</h1>
        <p>تحقق من عنوان الرابط أو عد إلى الصفحة الرئيسية.</p>
        <a className="button" href="/">العودة إلى الرئيسية</a>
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
        <a className="quiet" href="/v1/auth/sessions">عرض جلسات الدخول وإنهاؤها</a>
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
      <RowStatus rows={rows} error={error} empty="لا توجد طلبات لعرضها." />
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
  const [serverModels] = useRows(api, '/operations/models');
  const [opNotifs, setOpNotifs] = useRows(api, '/operations/notifications');
  const [activateCompany, setActivateCompany] = useState({});
  const [activateRole, setActivateRole] = useState({});
  const [confirmAction, setConfirmAction] = useState(null);
  const activeCompanies = (companies ?? []).filter((c) => c.status === 'ACTIVE');
  const enabledServerModels = (serverModels ?? []).filter((m) => m.target === 'SERVER_OCR' && m.enabled);
  const guestRows = (rows ?? []).filter((r) => r.isGuest);
  return <>
    <SectionTitle title="إدارة الحسابات والأفراد" detail="أضف أفرادًا جددًا وتحكم في حالة وصلاحية وحد الرفع اليومي لكل الحسابات." />
    {opNotifs?.items?.length > 0 && (
      <section className="panel" style={{ border: '1px solid var(--line)', background: '#f8fafc' }}>
        <div className="section-head" style={{ marginBottom: '0.5rem' }}>
          <h2 style={{ margin: 0 }}>إشعارات المشغّل {opNotifs.unreadCount > 0 ? `(${opNotifs.unreadCount} غير مقروء)` : ''}</h2>
          {opNotifs.unreadCount > 0 && (
            <button
              type="button"
              className="secondary"
              disabled={saving}
              onClick={() => run(async () => {
                await api('/operations/notifications/read-all', { body: {} });
                setOpNotifs((prev) => prev ? {
                  ...prev,
                  unreadCount: 0,
                  items: prev.items.map((n) => ({ ...n, readAt: n.readAt || new Date().toISOString() })),
                } : prev);
              })}
            >
              قراءة الكل
            </button>
          )}
        </div>
        {opNotifs.items.map((n) => (
          <div className="record" key={n.id} style={{ opacity: n.readAt ? 0.65 : 1 }}>
            <div>
              <strong>{n.title}</strong>
              <small>{date(n.createdAt)}</small>
              <p style={{ margin: '0.2rem 0 0' }}>{n.body}</p>
            </div>
            {!n.readAt && (
              <div className="actions">
                <button
                  type="button"
                  className="ghost"
                  disabled={saving}
                  onClick={() => run(async () => {
                    await api(`/operations/notifications/${n.id}/read`, { body: {} });
                    setOpNotifs((prev) => prev ? {
                      ...prev,
                      unreadCount: Math.max(0, prev.unreadCount - 1),
                      items: prev.items.map((item) => item.id === n.id ? { ...item, readAt: new Date().toISOString() } : item),
                    } : prev);
                  })}
                >
                  تحديد كمقروء
                </button>
              </div>
            )}
          </div>
        ))}
      </section>
    )}
    <section className="panel">
      <h2>إعدادات مستويات العضوية وموديلات الذكاء الاصطناعي</h2>
      <p className="muted">
        <strong>Normal</strong>: بدون تحليل ذكاء اصطناعي · <strong>Gold</strong>: أعضاء الشركات بحد يومي بتوقيت القاهرة (افتراضي 10 ملفات) وموديل اقتصادي · <strong>Diamond</strong>: مفتوح بلا حد يومي بأعلى موديل. العميل لا يرى اسم الموديل أو اختياره إطلاقاً.
      </p>
      <form className="filter-form" onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const docLimit = Number(data.get('defaultDailyDocumentLimit'));
        const qLimit = Number(data.get('defaultDailyQuestionLimit'));
        const goldDocLimit = Number(data.get('goldDailyDocumentLimit'));
        const goldQLimit = Number(data.get('goldDailyQuestionLimit'));
        const goldAiModelId = String(data.get('goldAiModelId') || '').trim() || null;
        const diamondAiModelId = String(data.get('diamondAiModelId') || '').trim() || null;
        if (!Number.isInteger(docLimit) || docLimit < 0 || docLimit > 1000) return;
        if (!Number.isInteger(qLimit) || qLimit < 0 || qLimit > 1000) return;
        if (!Number.isInteger(goldDocLimit) || goldDocLimit < 1 || goldDocLimit > 1000) return;
        if (!Number.isInteger(goldQLimit) || goldQLimit < 1 || goldQLimit > 1000) return;
        run(async () => setPolicy(await api('/operations/policy', {
          body: {
            defaultDailyDocumentLimit: docLimit,
            defaultDailyQuestionLimit: qLimit,
            goldDailyDocumentLimit: goldDocLimit,
            goldDailyQuestionLimit: goldQLimit,
            goldAiModelId,
            diamondAiModelId,
          },
        })));
      }}>
        <label>حد ملفات Gold يوميًا (بتوقيت القاهرة)
          <input name="goldDailyDocumentLimit" type="number" min={1} max={1000} required key={`gd-${policy?.goldDailyDocumentLimit}`} defaultValue={policy?.goldDailyDocumentLimit ?? 10} />
        </label>
        <label>حد أسئلة Gold يوميًا (بتوقيت القاهرة)
          <input name="goldDailyQuestionLimit" type="number" min={1} max={1000} required key={`gq-${policy?.goldDailyQuestionLimit}`} defaultValue={policy?.goldDailyQuestionLimit ?? 10} />
        </label>
        <label>موديل الذكاء الاصطناعي لعضوية Gold
          <select name="goldAiModelId" key={`gm-${policy?.goldAiModelId ?? ''}`} defaultValue={policy?.goldAiModelId ?? ''}>
            <option value="">الافتراضي المتاح (Fallback آمن)</option>
            {enabledServerModels.map((m) => (
              <option key={m.id} value={m.id}>{m.name} ({m.provider}:{m.modelId})</option>
            ))}
          </select>
        </label>
        <label>موديل الذكاء الاصطناعي لعضوية Diamond
          <select name="diamondAiModelId" key={`dm-${policy?.diamondAiModelId ?? ''}`} defaultValue={policy?.diamondAiModelId ?? ''}>
            <option value="">الافتراضي المتاح (Fallback آمن)</option>
            {enabledServerModels.map((m) => (
              <option key={m.id} value={m.id}>{m.name} ({m.provider}:{m.modelId})</option>
            ))}
          </select>
        </label>
        <label>عدد الملفات الافتراضي (عام)
          <input name="defaultDailyDocumentLimit" type="number" min={0} max={1000} required key={`d-${policy?.defaultDailyDocumentLimit}`} defaultValue={policy?.defaultDailyDocumentLimit ?? 5} />
        </label>
        <label>عدد الأسئلة الافتراضي (عام)
          <input name="defaultDailyQuestionLimit" type="number" min={0} max={1000} required key={`q-${policy?.defaultDailyQuestionLimit}`} defaultValue={policy?.defaultDailyQuestionLimit ?? 5} />
        </label>
        <button disabled={saving || !policy}>حفظ إعدادات المستويات والموديلات</button>
      </form>
    </section>
    {guestRows.length > 0 && (
      <section className="panel" style={{ border: '2px solid #163569', background: '#f5f9ff' }}>
        <h2>حسابات الضيوف بانتظار التفعيل ({guestRows.length})</h2>
        <p className="muted">اختر شركة لربط الحساب بها أو اختر «بدون شركة» لتفعيل الحساب كفرد مستقل فورًا.</p>
        {guestRows.map((guest) => {
          const selectedCo = activateCompany[guest.id] ?? '';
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
                  <option value="">بدون شركة (تفعيل كفرد مستقل)</option>
                  {activeCompanies.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
                {selectedCo && (
                  <select
                    value={selectedRole}
                    onChange={(e) => setActivateRole((p) => ({ ...p, [guest.id]: e.target.value }))}
                  >
                    <option value="MEMBER">عضو مشترك</option>
                    <option value="CALL_CENTER">موظف كول سنتر</option>
                    <option value="DOCTOR">طبيب (خيار إضافي)</option>
                    <option value="ADMIN">مسؤول شركة</option>
                  </select>
                )}
                <button
                  disabled={saving}
                  onClick={() => run(async () => {
                    const updated = await api(`/operations/accounts/${guest.id}/activate`, {
                      body: selectedCo ? { companyId: selectedCo, role: selectedRole } : {},
                    });
                    setRows((prev) => prev?.map((item) => item.id === guest.id ? updated : item));
                  })}
                >
                  {selectedCo ? 'تفعيل وربط بالشركة ✓' : 'تفعيل كفرد مستقل ✓'}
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
      <RowStatus rows={rows} error={error} empty="لا توجد حسابات مطابقة." />
      {rows?.map((row) => <div className="record" key={row.id}>
        <div>
          <strong><bdi>{row.displayName || row.email}</bdi></strong>{' '}
          <span className="badge">{row.platformRole === 'OPERATOR' ? 'OPERATOR' : (row.membershipTier || 'NORMAL')}</span>
          <small>
            <bdi>{row.email}</bdi> · {row.platformRole === 'OPERATOR' ? 'أدمن المنصة' : row.pending ? 'بانتظار إنشاء الحساب' : row.isGuest ? 'ضيف · بانتظار التفعيل' : 'مشترك مفعّل'} · {row.disabledAt ? 'موقوف' : row.pending ? 'بانتظار قبول الدعوة' : 'نشط'} · ملفات: {row.dailyDocumentLimit !== null && row.dailyDocumentLimit !== undefined ? `${row.dailyDocumentLimit}/يوم (مخصص)` : `${policy?.goldDailyDocumentLimit ?? 10}/يوم (Gold)`} · أسئلة: {row.dailyQuestionLimit !== null && row.dailyQuestionLimit !== undefined ? `${row.dailyQuestionLimit}/يوم (مخصص)` : `${policy?.goldDailyQuestionLimit ?? 10}/يوم (Gold)`}
            {row.memberships?.length ? ` · ${row.memberships.map((m) => `${m.companyName} (${m.role === 'ADMIN' ? 'مسؤول' : m.role === 'CALL_CENTER' ? 'كول سنتر' : m.role === 'DOCTOR' ? 'طبيب' : 'عضو'})`).join('، ')}` : ''}
          </small>
        </div>
        <div className="actions">
          {row.platformRole !== 'OPERATOR' && (
            <select
              aria-label={`مستوى عضوية ${row.email}`}
              value={row.membershipTier || 'NORMAL'}
              disabled={saving}
              onChange={(event) => {
                const nextTier = event.target.value;
                run(async () => {
                  const updated = await api(`/operations/accounts/${row.id}/tier`, { body: { membershipTier: nextTier } });
                  setRows((previous) => previous?.map((item) => item.id === row.id ? updated : item));
                });
              }}
            >
              <option value="NORMAL">Normal (بدون AI)</option>
              <option value="GOLD">Gold (10/يوم)</option>
              <option value="DIAMOND">Diamond (مفتوح)</option>
            </select>
          )}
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
              if (nextRole === 'OPERATOR') {
                setConfirmAction({
                  title: 'تأكيد الترقية إلى أدمن المنصة',
                  detail: `سيحصل الحساب (${row.email}) على صلاحيات إدارة المنصة الكاملة.`,
                  expectedText: row.email,
                  confirmLabel: 'تأكيد الترقية لأدمن',
                  execute: () => run(async () => {
                    const updated = await api(`/operations/accounts/${row.id}/role`, { body: { platformRole: 'OPERATOR' } });
                    setRows((previous) => previous?.map((item) => item.id === row.id ? updated : item));
                  }),
                });
                return;
              }
              run(async () => {
                const updated = await api(`/operations/accounts/${row.id}/role`, { body: { platformRole: nextRole } });
                setRows((previous) => previous?.map((item) => item.id === row.id ? updated : item));
              });
            }}>{row.platformRole === 'OPERATOR' ? 'تحويل إلى فرد' : 'ترقية إلى أدمن'}</button>
            <button className="secondary" disabled={saving} onClick={() => {
              const disabled = !row.disabledAt;
              if (disabled) {
                setConfirmAction({
                  title: 'تأكيد إيقاف الحساب',
                  detail: `سيتم إيقاف الحساب (${row.email}) وإنهاء صلاحية جلساته الحالية فورًا.`,
                  expectedText: row.email,
                  confirmLabel: 'تأكيد إيقاف الحساب',
                  execute: () => run(async () => {
                    const updated = await api(`/operations/accounts/${row.id}/state`, { body: { disabled: true } });
                    setRows((previous) => previous?.map((item) => item.id === row.id ? updated : item));
                  }),
                });
                return;
              }
              run(async () => {
                const updated = await api(`/operations/accounts/${row.id}/state`, { body: { disabled: false } });
                setRows((previous) => previous?.map((item) => item.id === row.id ? updated : item));
              });
            }}>{row.disabledAt ? 'إعادة التفعيل' : 'إيقاف الحساب'}</button>
          </>}
        </div>
      </div>)}
      <a className="quiet" href="/v1/auth/login?mode=operations">إعادة التحقق بخطوتين</a>
    </section>
    {confirmAction && (
      <TypedConfirmDialog
        title={confirmAction.title}
        detail={confirmAction.detail}
        expectedText={confirmAction.expectedText}
        confirmLabel={confirmAction.confirmLabel}
        busy={saving}
        onCancel={() => setConfirmAction(null)}
        onConfirm={async () => {
          const fn = confirmAction.execute;
          setConfirmAction(null);
          await fn();
        }}
      />
    )}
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
    <SectionTitle title="إدارة نماذج الذكاء الاصطناعي" detail="اختر المزوّد (Google Gemini أو ChatGPT أو Claude أو Ollama محلي أو ملف GGUF للموبايل) وأضف الـ API Key الخاص به." />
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
      <h2>النماذج المضافة</h2>
      <RowStatus rows={rows} error={error} empty="لا توجد نماذج مضافة حاليًا. يتم استخدام إعدادات الخادم الافتراضية." />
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
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [detailsError, setDetailsError] = useState('');
  const [confirmRotate, setConfirmRotate] = useState(null);

  const loadDetails = async (companyId) => {
    setSelectedId(companyId);
    setLoadingDetails(true);
    setDetailsError('');
    try {
      setDetails(await api(`/operations/companies/${companyId}`));
    } catch (err) {
      setDetailsError(err?.message || 'تعذّر تحميل أعضاء الشركة.');
    } finally {
      setLoadingDetails(false);
    }
  };

  const refreshLists = async () => {
    const [nextCompanies] = await Promise.all([
      api('/operations/companies'),
      onCompanyActivated?.(),
    ]);
    setCompanies(nextCompanies);
  };

  const pendingQueue = (queue ?? []).filter((item) => item.status === 'PENDING');
  const activeAwaitingAdmin = (queue ?? []).filter((item) => item.status === 'ACTIVE');

  const activateOrIssue = async (item, delivery) => {
    try {
      const result = await api(`/operations/companies/${item.id}/activate`, { body: { delivery } });
      setIssued(delivery === 'manual' && result?.token ? result : null);
      await refreshLists();
    } catch (err) {
      if (err?.status === 409) {
        await refreshLists().catch(() => {});
      }
      throw err;
    }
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
          await onCompanyActivated?.();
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
          <label>بريد المسؤول <input name="adminEmail" type="email" dir="ltr" required maxLength={254} placeholder="مثال: admin@your-company.com" /></label>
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

    <section className="panel company-panel">
      <h2>طلبات تسجيل الشركات المعلّقة ({pendingQueue.length})</h2>
      {pendingQueue.length === 0 && <p className="muted">لا توجد طلبات معلّقة.</p>}
      {pendingQueue.map((item) => <div className="record" key={item.id}>
        <div>
          <strong>{item.name}</strong>
          <small>بانتظار التفعيل · {date(item.createdAt)}</small>
        </div>
        <div className="actions">
          <button disabled={saving} onClick={() => run(() => activateOrIssue(item, 'manual'))}>تفعيل وإنشاء كود</button>
          <button className="secondary" disabled={saving} onClick={() => run(() => activateOrIssue(item, 'email'))}>إرسال بالبريد</button>
        </div>
      </div>)}
    </section>

    {issued?.token && InvitationCode && <InvitationCode key={issued.id} invitation={issued} onClose={() => setIssued(null)} />}

    {activeAwaitingAdmin.length > 0 && <section className="panel company-panel">
      <h2>جهات مفعّلة بانتظار ربط مسؤول ({activeAwaitingAdmin.length})</h2>
      <p className="muted">هذه الجهات مفعّلة بالفعل ولا تحتاج تفعيلًا جديدًا. يمكنك إصدار أو تجديد كود دعوة المسؤول فقط.</p>
      {activeAwaitingAdmin.map((item) => <div className="record" key={item.id}>
        <div>
          <strong>{item.name}</strong>
          <small>مفعّلة · بدون مسؤول نشط · {date(item.createdAt)}</small>
        </div>
        <div className="actions">
          <button className="secondary" disabled={saving} onClick={() => run(() => activateOrIssue(item, 'manual'))}>إصدار كود مسؤول</button>
          <button className="ghost" disabled={saving} onClick={() => run(() => activateOrIssue(item, 'email'))}>إرسال بالبريد</button>
        </div>
      </div>)}
    </section>}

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
          <button type="button" className="ghost" disabled={saving} onClick={() => setConfirmRotate(company)}>تجديد الكود</button>
          <button type="button" className="secondary" disabled={saving || loadingDetails} onClick={() => loadDetails(company.id)}>إدارة الأعضاء</button>
        </div>
      </div>)}
    </section>

    {confirmRotate && (
      <TypedConfirmDialog
        title="تأكيد تجديد كود التسجيل"
        detail={`سيتم إيقاف كود التسجيل القديم لشركة «${confirmRotate.name}» وإصدار كود جديد فورًا.`}
        expectedText={confirmRotate.name}
        confirmLabel="تأكيد تجديد الكود"
        busy={saving}
        onCancel={() => setConfirmRotate(null)}
        onConfirm={async () => {
          const target = confirmRotate;
          setConfirmRotate(null);
          await run(async () => {
            const res = await api(`/operations/companies/${target.id}/join-code/rotate`, { body: {} });
            setCompanies((prev) => prev?.map((c) => c.id === target.id ? { ...c, joinCode: res.joinCode } : c));
            if (details?.company?.id === target.id) {
              setDetails((d) => d ? { ...d, company: { ...d.company, joinCode: res.joinCode } } : d);
            }
          });
        }}
      />
    )}

    {detailsError && <p className="error" role="alert">{detailsError}</p>}
    {loadingDetails && !details && <p role="status">جاري تحميل الأعضاء…</p>}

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

function csvCell(value) {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function PlatformActivity({ api }) {
  const [filters, setFilters] = useState({ action: '', actor: '', from: '', to: '' });
  const [applied, setApplied] = useState({ action: '', actor: '', from: '', to: '' });
  const params = new URLSearchParams();
  if (applied.action) params.set('action', applied.action);
  if (applied.actor) params.set('actor', applied.actor);
  if (applied.from) params.set('from', applied.from);
  if (applied.to) params.set('to', applied.to);
  const path = params.toString() ? `/operations/activity?${params}` : '/operations/activity';
  const [rows, , error] = useRows(api, path);

  const exportCsv = () => {
    if (!rows?.length) return;
    const header = ['التاريخ', 'الإجراء', 'اسم المنفّذ', 'بريد المنفّذ', 'المعرّف'];
    const lines = [
      header.map(csvCell).join(','),
      ...rows.map((r) => [
        dateTimeFmt(r.createdAt),
        actionNames[r.action] || r.action,
        r.actorName || '',
        r.actorEmail || '',
        r.resourceId || '',
      ].map(csvCell).join(',')),
    ];
    const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `meditrust-audit-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return <>
    <SectionTitle
      title="سجل عمليات المنصة"
      action={
        <button type="button" className="secondary" disabled={!rows?.length} onClick={exportCsv}>
          تصدير CSV
        </button>
      }
    />
    <section className="panel" style={{ marginBottom: '1rem' }}>
      <form
        className="form"
        onSubmit={(event) => {
          event.preventDefault();
          setApplied({
            action: filters.action,
            actor: filters.actor.trim(),
            from: filters.from,
            to: filters.to,
          });
        }}
      >
        <div className="two-col">
          <label>
            نوع الإجراء
            <select value={filters.action} onChange={(e) => setFilters((p) => ({ ...p, action: e.target.value }))}>
              <option value="">جميع الإجراءات</option>
              {Object.entries(actionNames).map(([key, label]) => (
                <option key={key} value={key}>{label}</option>
              ))}
            </select>
          </label>
          <label>
            المنفّذ (الاسم أو البريد)
            <input
              type="search"
              value={filters.actor}
              onChange={(e) => setFilters((p) => ({ ...p, actor: e.target.value }))}
              placeholder="مثال: admin@example.com"
            />
          </label>
        </div>
        <div className="two-col">
          <label>
            من تاريخ
            <input type="date" value={filters.from} onChange={(e) => setFilters((p) => ({ ...p, from: e.target.value }))} />
          </label>
          <label>
            إلى تاريخ
            <input type="date" value={filters.to} onChange={(e) => setFilters((p) => ({ ...p, to: e.target.value }))} />
          </label>
        </div>
        <div className="actions">
          <button type="submit">تصفية السجل</button>
          <button
            type="button"
            className="ghost"
            onClick={() => {
              const empty = { action: '', actor: '', from: '', to: '' };
              setFilters(empty);
              setApplied(empty);
            }}
          >
            إعادة تعيين
          </button>
        </div>
      </form>
    </section>
    {rows ? <Activity items={rows} title="العمليات الإدارية الأخيرة" references /> : <RowStatus rows={rows} error={error} />}
  </>;
}
