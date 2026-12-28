import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import QRCode from "qrcode";
import { AccountPage, PlatformAccounts, PlatformActivity, PlatformCompanies, PlatformModels, PublicInformation, SupportPage } from "./account-pages.jsx";
import { DoctorWorkspace, ShareDocumentPanel, SharedDocumentsPanel } from "./doctor-and-share.jsx";
import {
  AdminAnalyticsPage,
  CallCenterWorkspace,
  ClinicQrPanel,
  DependentsPage,
  LabTrendsAndInteractions,
  MedicalSummaryPrintModal,
  NotificationsBell,
  ReviewsCenterPage,
} from "./v2-pages.jsx";
import "./styles.css";
import "./workspace.css";
import "./care.css";
import { createCareApi } from "./care-api.js";
import { CARE_COPY } from "./care-copy.js";
import { resolveDeepLink } from "./deep-link.js";
import { MtDependentSwitcher, MtFormField } from "./care-components.jsx";
import {
  AppointmentsPage,
  BookingFlowPage,
  CareHomePage,
  DoctorProfilePage,
  DoctorsPage,
  ProviderDetailPage,
  ProvidersPage,
  SpecialtiesPage,
} from "./care-pages.jsx";
import {
  Activity,
  PersonalOverview,
  SectionTitle,
  Stat,
  TaskCenter,
  WorkspaceShell,
} from "./workspace.jsx";

const label = {
  ALLERGY: "حساسية",
  CONDITION: "حالة مرضية",
  MEDICATION: "دواء",
  LAB_RESULT: "نتيجة تحليل",
  PRESCRIPTION: "روشتة طبية",
  LAB_REPORT: "تقرير تحليل مخبري",
  DISCHARGE_SUMMARY: "ملخص خروج من المستشفى",
  IMAGING_REPORT: "تقرير أشعة / تصوير طبي",
  OTHER: "مستند طبي آخر",
  QUEUED: "بانتظار المعالجة",
  PROCESSING: "قيد القراءة",
  REVIEW: "جاهز للمراجعة",
  NEEDS_TYPE_CONFIRMATION: "يحتاج تأكيد نوع المستند",
  NEEDS_INFO: "يحتاج معلومات إضافية",
  APPROVED: "معتمَد",
  REJECTED: "مرفوض",
  FAILED: "تعذّرت القراءة",
  PENDING: "بانتظار التفعيل",
  ACTIVE: "مفعّلة",
  dose: "الجرعة",
  strength: "التركيز",
  form: "الشكل الدوائي",
  frequency: "التكرار",
  duration: "المدة",
  quantity: "الكمية",
  prescriber: "الطبيب المعالج",
  value: "النتيجة / القيمة",
  unit: "الوحدة",
  range: "المدى المرجعي",
  flag: "المؤشر (طبيعي / مرتفع / منخفض)",
  admissionDate: "تاريخ الدخول",
  dischargeDate: "تاريخ الخروج",
  procedures: "الإجراءات الطبية",
  dischargeMedications: "أدوية الخروج",
  modality: "نوع الفحص",
  bodyPart: "موضع الفحص",
  impression: "الخلاصة / التقرير",
  note: "ملاحظات",
};
const kinds = ["CONDITION", "ALLERGY", "MEDICATION", "LAB_RESULT"];
const keys = {
  MEDICATION: ["strength", "form", "dose", "frequency", "duration", "quantity", "prescriber", "note"],
  LAB_RESULT: ["value", "unit", "range", "flag", "note"],
};
const reviewTypes = ["PRESCRIPTION", "LAB_REPORT", "DISCHARGE_SUMMARY", "IMAGING_REPORT", "OTHER"];
const reviewFieldsByType = {
  PRESCRIPTION: ["strength", "form", "dose", "frequency", "duration", "quantity", "prescriber", "note"],
  LAB_REPORT: ["value", "unit", "range", "flag", "note"],
  DISCHARGE_SUMMARY: ["admissionDate", "dischargeDate", "procedures", "dischargeMedications", "note"],
  IMAGING_REPORT: ["modality", "bodyPart", "impression", "note"],
  OTHER: ["note"],
};
const reviewTitleByType = {
  PRESCRIPTION: "اسم الدواء",
  LAB_REPORT: "اسم التحليل",
  DISCHARGE_SUMMARY: "التشخيص",
  IMAGING_REPORT: "عنوان الفحص / النتيجة",
  OTHER: "الوصف",
};
const confidenceMeta = {
  high: { text: "ثقة عالية", bg: "#e6f4ea", color: "#137333" },
  medium: { text: "ثقة متوسطة", bg: "#fef7e0", color: "#8a5a00" },
  low: { text: "تحتاج مراجعة", bg: "#fce8e6", color: "#a50e0e" },
};
const number = new Intl.NumberFormat("ar-EG-u-nu-latn");
const day = (value) => {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const yyyy = d.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
};
const dateTime = (value) => {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
};

let refreshInFlight = null;
async function tryRefreshSession() {
  if (!refreshInFlight) {
    refreshInFlight = fetch("/v1/auth/refresh", {
      method: "POST",
      headers: { "X-Portal-Request": "1" },
    })
      .then((r) => r.ok)
      .catch(() => false)
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
}

function translateApiMessage(raw, status) {
  const joined = Array.isArray(raw) ? raw.join(" · ") : String(raw || "");
  if (!joined) return "تعذّر إتمام الطلب";
  if (/doctor access requires an active/i.test(joined) || /not authorized as a doctor/i.test(joined)) {
    return "بوابة الطبيب متاحة فقط للحسابات المرتبطة بعضوية طبيب مفعّلة في مستشفى أو عيادة.";
  }
  if (/invalid username or password/i.test(joined)) {
    return "اسم المستخدم أو كلمة المرور غير صحيحة.";
  }
  if (/account is disabled/i.test(joined)) {
    return "هذا الحساب موقوف حاليًا. تواصل مع الإدارة.";
  }
  if (/identity provider unavailable/i.test(joined)) {
    return "خدمة تسجيل الدخول غير متاحة حاليًا. حاول مرة أخرى.";
  }
  if (/recent mfa required|mfa required/i.test(joined) || (status === 403 && /^forbidden$/i.test(joined))) {
    return "تحتاج هذه العملية إعادة التحقق من جلسة الأدمن (MFA). اضغط زر إعادة التحقق بالأسفل.";
  }
  if (/api key must be at least 8|apiKey must be longer/i.test(joined)) {
    return "مفتاح الـ API قصير جدًا (يجب أن يكون 8 أحرف على الأقل).";
  }
  if (/model id must not contain spaces|modelId must match/i.test(joined)) {
    return "معرّف الموديل (Model ID) لا يجب أن يحتوي على مسافات (مثال: gemini-3.5-flash أو gpt-4.1-mini).";
  }
  if (/valid \.gguf filename/i.test(joined)) {
    return "اسم ملف الموبايل يجب أن يكون اسم ملف صالح ينتهي بـ .gguf (حروف إنجليزية وأرقام فقط).";
  }
  if (/private host ending in \/api\/chat/i.test(joined)) {
    return "رابط Ollama المحلي يجب أن يكون عنوانًا داخليًا ينتهي بـ /api/chat (مثل http://ollama:11434/api/chat).";
  }
  if (/mobile model url must use https/i.test(joined)) {
    return "رابط تنزيل موديل الموبايل يجب أن يبدأ بـ https://.";
  }
  if (/custom endpoint url is only supported/i.test(joined)) {
    return "الرابط المخصص متاح فقط لموديلات Ollama المحلية أو ملفات الموبايل GGUF.";
  }
  if (/invalid endpoint url/i.test(joined)) {
    return "صيغة الرابط غير صالحة. تأكد أنه يبدأ بـ https:// أو http://.";
  }
  return joined;
}

async function api(
  path,
  {
    body,
    type = "application/json",
    method = body === undefined ? "GET" : "POST",
    _retried = false,
  } = {},
) {
  const headers = { "X-Portal-Request": "1" };
  if (body !== undefined) headers["Content-Type"] = type;
  const response = await fetch(`/v1${path}`, {
    method,
    headers,
    body:
      type === "application/json" && body !== undefined
        ? JSON.stringify(body)
        : body,
  });
  if (response.status === 401 && !_retried && !path.startsWith("/auth/")) {
    const refreshed = await tryRefreshSession();
    if (refreshed) {
      return api(path, { body, type, method, _retried: true });
    }
  }
  let result = {};
  try {
    result = await response.json();
  } catch {
    result = {};
  }
  if (!response.ok)
    throw Object.assign(
      new Error(translateApiMessage(result.message, response.status)),
      {
        status: response.status,
        code: result.error,
      },
    );
  return result;
}

function Brand() {
  return (
    <a className="brand" href="/">
      <span className="brand-mark" aria-hidden="true">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 3.5V20.5" stroke="#38BDF8" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="12" cy="6" r="2.5" fill="#FFFFFF" stroke="#38BDF8" strokeWidth="1.6" />
          <circle cx="12" cy="12" r="2.5" fill="#38BDF8" />
          <circle cx="12" cy="18" r="2.5" fill="#FFFFFF" stroke="#38BDF8" strokeWidth="1.6" />
        </svg>
      </span>
      <strong>mediTrust</strong>
    </a>
  );
}
function Empty({ children }) {
  return <p className="empty">{children}</p>;
}
function ErrorText({ error, mfaUrl }) {
  return (
    error && (
      <div className="error" role="alert" style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", alignItems: "center" }}>
        <span>
          {error.status === 401
            ? "انتهت الجلسة. سجّل دخولك مرة أخرى."
            : error.message}
        </span>
        {error.status === 403 && mfaUrl && (
          <a className="button secondary" href={mfaUrl}>
            إعادة التحقق (MFA) الآن
          </a>
        )}
      </div>
    )
  );
}

function CardSummary({ data, lang = "ar" }) {
  if (!data) return null;
  const en = lang === "en";
  const titles = en
    ? {
        ALLERGY: "Allergies",
        CONDITION: "Relevant conditions",
        MEDICATION: "Current medications",
      }
    : {
        ALLERGY: "الحساسية",
        CONDITION: "الحالات المرضية",
        MEDICATION: "الأدوية الحالية",
      };
  const relationText = {
    SPOUSE: en ? "Spouse" : "الزوج / الزوجة",
    CHILD: en ? "Child" : "ابن / ابنة",
    PARENT: en ? "Parent" : "الوالد / الوالدة",
    OTHER: en ? "Family member" : "أحد أفراد العائلة",
  };
  return (
    <div className="summary" dir={en ? "ltr" : "rtl"}>
      {data.name && <h2>{data.name}</h2>}
      {(data.bloodType || data.relation || data.companyName || data.emergencyContact || data.emergencyNotes) && (
        <div style={{ display: "grid", gap: "0.3rem", marginBottom: "0.8rem", padding: "0.65rem 0.85rem", borderRadius: "10px", background: "#f0f5fc", border: "1px solid var(--line)" }}>
          {data.relation && (
            <small><strong>{en ? "Relation" : "صلة القرابة"}:</strong> {relationText[data.relation] || data.relation}</small>
          )}
          {data.companyName && (
            <small><strong>{en ? "Organization" : "الجهة / الشركة"}:</strong> {data.companyName}</small>
          )}
          {data.bloodType && (
            <small><strong>{en ? "Blood type" : "فصيلة الدم"}:</strong> <bdi dir="ltr">{data.bloodType}</bdi></small>
          )}
          {data.emergencyContact && (
            <small><strong>{en ? "Emergency contact" : "رقم تواصل الطوارئ"}:</strong> <bdi dir="ltr">{data.emergencyContact}</bdi></small>
          )}
          {data.emergencyNotes && (
            <small><strong>{en ? "Emergency notes" : "ملاحظات الطوارئ"}:</strong> {data.emergencyNotes}</small>
          )}
        </div>
      )}
      {Object.entries(titles).map(([kind, title]) => {
        const entries = (data.entries ?? []).filter((item) => item.kind === kind);
        return (
          <section key={kind}>
            <h3>{title}</h3>
            {entries.length ? (
              <ul>
                {entries.map((entry, i) => (
                  <li key={`${kind}-${i}`}>
                    <strong>{entry.title}</strong>
                    {entry.dose && <span> · {entry.dose}</span>}
                    <small>
                      {entry.source === "DEPENDENT_PROFILE"
                        ? en
                          ? "Family dependent profile"
                          : "ملف أحد أفراد العائلة"
                        : entry.source === "SELF_REPORTED"
                          ? en
                            ? "Self-reported"
                            : "أضافها صاحب الملف"
                          : en
                            ? "Reviewed by the record owner"
                            : "راجعها صاحب الملف"}
                      {entry.reviewedAt ? ` · ${day(entry.reviewedAt, lang)}` : ""}
                    </small>
                  </li>
                ))}
              </ul>
            ) : (
              <p>
                {(() => {
                  const st = data.sectionStates?.[kind];
                  if (st === "WITHHELD") {
                    return en ? "Withheld by patient" : "حجبه المريض عن المشاركة";
                  }
                  if (st === "NOT_APPLICABLE") {
                    return en ? "Not applicable" : "لا ينطبق";
                  }
                  return en ? "Nothing recorded" : "لا توجد بيانات مسجلة";
                })()}
              </p>
            )}
          </section>
        );
      })}
    </div>
  );
}

function EmergencyPage() {
  const [lang, language] = useState("ar");
  const [state, setState] = useState(null);
  const en = lang === "en";
  useEffect(() => {
    const tag = document.createElement("meta");
    tag.name = "robots";
    tag.content = "noindex, nofollow, noarchive";
    document.head.append(tag);
    const token = location.hash.slice(1);
    if (!/^[\w-]{43}$/.test(token)) {
      setState(false);
      return;
    }
    api("/emergency/lookup", { body: { token } })
      .then(setState)
      .catch(() => setState(false));
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = en ? "ltr" : "rtl";
  }, [lang]);
  return (
    <main className="emergency-page">
      <header>
        <Brand />
        <button className="ghost" onClick={() => language(en ? "ar" : "en")}>
          {en ? "العربية" : "English"}
        </button>
      </header>
      <article className="panel">
        <p className="eyebrow">{en ? "Medical portal" : "بوابة الملف الطبي"}</p>
        <h1>{en ? "Emergency summary" : "ملخص الطوارئ"}</h1>
        {state ? (
          <>
            <p className="muted">
              {en ? "Published" : "آخر نشر"} · {day(state.publishedAt, lang)}
            </p>
            <CardSummary data={state.summary} lang={lang} />
          </>
        ) : (
          <p role="status">
            {state === null
              ? en
                ? "Loading summary…"
                : "جاري تحميل الملخص…"
              : en
                ? "This card is unavailable."
                : "هذه البطاقة غير متاحة."}
          </p>
        )}
      </article>
    </main>
  );
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

function UnifiedLoginPage({ error: initialError, onSignedIn }) {
  const query = new URLSearchParams(location.search);
  const message = query.get("error");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showTotp, setShowTotp] = useState(false);
  const [totp, setTotp] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState(null);
  const [signInOptions, setSignInOptions] = useState(null);
  const [showRegister, setShowRegister] = useState(message === "company_code");
  const [companyCode, setCompanyCode] = useState("");
  const [checkingCode, setCheckingCode] = useState(false);
  const [codeError, setCodeError] = useState(null);

  useEffect(() => {
    api("/auth/options").then(setSignInOptions).catch(() => {});
  }, []);

  async function handlePasswordLogin(event) {
    event.preventDefault();
    const trimmedUser = username.trim();
    if (!trimmedUser || !password) {
      setFormError("أدخل البريد الإلكتروني أو اسم المستخدم وكلمة المرور.");
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      const payload = { username: trimmedUser, password };
      if (totp.trim()) payload.totp = totp.trim();
      const result = await api("/auth/password-login", { body: payload });
      if (result?.fallbackUrl) {
        location.assign(result.fallbackUrl);
        return;
      }
      if (onSignedIn) {
        onSignedIn();
      } else {
        location.assign("/");
      }
    } catch (err) {
      setFormError(err?.message || "تعذّر تسجيل الدخول. تأكد من البيانات وحاول مرة أخرى.");
    } finally {
      setSubmitting(false);
    }
  }

  function handleGoogleClick(event) {
    if (signInOptions?.google === false) {
      event.preventDefault();
      setFormError("تسجيل الدخول بواسطة جوجل غير مفعّل حاليًا من إعدادات الخادم.");
    }
  }

  async function startRegistration(event) {
    event.preventDefault();
    const trimmed = companyCode.trim();
    if (trimmed.length < 4) {
      setCodeError("أدخل كود الشركة الصحيح أولًا.");
      return;
    }
    setCheckingCode(true);
    setCodeError(null);
    try {
      await api("/auth/verify-company-code", { body: { code: trimmed } });
      try { sessionStorage.setItem("meditrust_company_code", trimmed); } catch {}
      location.assign(`/v1/auth/register?code=${encodeURIComponent(trimmed)}`);
    } catch (err) {
      setCodeError(err?.status === 429 ? "محاولات كثيرة جدًا. انتظر دقيقة وحاول مجددًا." : "كود الشركة غير صحيح أو منتهي الصلاحية. اطلب الكود من شركتك.");
    } finally {
      setCheckingCode(false);
    }
  }

  return (
    <main className="simple-login-page">
      <section className="simple-login-card" aria-labelledby="simple-login-title">
        <a className="quiet simple-login-back" href="/">← العودة للصفحة الرئيسية</a>
        <div className="simple-login-header">
          <Brand />
          <h1 id="simple-login-title">تسجيل الدخول</h1>
          <p className="simple-login-subtitle">
            سجّل دخولك بحسابك وسيتم توجيهك تلقائيًا إلى مساحتك.
          </p>
        </div>

        {message === "unavailable" && <p className="error" role="alert">خدمة تسجيل الدخول غير متاحة حاليًا. حاول مرة أخرى.</p>}
        {message === "callback" && <p className="error" role="alert">لم يكتمل تسجيل الدخول. حاول مرة أخرى.</p>}
        {message === "company_code" && <p className="error" role="alert">كود الشركة غير صحيح أو منتهي الصلاحية.</p>}
        {formError && <p className="error" role="alert">{formError}</p>}
        <ErrorText error={initialError} />

        <form className="form simple-login-form" onSubmit={handlePasswordLogin}>
          <label>
            البريد الإلكتروني أو اسم المستخدم
            <input
              type="text"
              name="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              dir="ltr"
              autoComplete="username"
              placeholder="name@example.com"
              required
              autoFocus
            />
          </label>
          <label>
            كلمة المرور
            <div className="simple-password-field">
              <input
                type={showPassword ? "text" : "password"}
                name="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                dir="ltr"
                autoComplete="current-password"
                placeholder="••••••••"
                required
              />
              <button
                type="button"
                className="simple-password-toggle"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"}
              >
                {showPassword ? "إخفاء" : "إظهار"}
              </button>
            </div>
          </label>

          {showTotp && (
            <label>
              رمز التحقق بخطوتين (2FA)
              <input
                type="text"
                name="totp"
                value={totp}
                onChange={(e) => setTotp(e.target.value)}
                dir="ltr"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="123456"
                maxLength={16}
              />
            </label>
          )}

          <button className="simple-login-submit" disabled={submitting}>
            {submitting ? "جاري تسجيل الدخول…" : "تسجيل الدخول"}
          </button>
        </form>

        {signInOptions?.google === true && (
          <a className="secondary" href="/v1/auth/google" onClick={handleGoogleClick}>
            <GoogleMark /> الدخول باستخدام Google
          </a>
        )}
        <div className="simple-login-links">
          {signInOptions?.selfService !== false && (
            <>
              <a className="quiet" href="/v1/auth/register">إنشاء حساب جديد</a>
              <a className="quiet" href="/v1/auth/recover">نسيت كلمة المرور؟</a>
              <button type="button" className="quiet" onClick={() => setShowRegister((v) => !v)}>
                {showRegister ? "إخفاء كود الشركة" : "لدي كود شركة"}
              </button>
            </>
          )}
          <button type="button" className="quiet" onClick={() => setShowTotp((v) => !v)}>
            {showTotp ? "إخفاء رمز التحقق" : "لدي رمز تحقق (2FA)"}
          </button>
        </div>

        {showRegister && signInOptions?.selfService !== false && (
          <form className="form simple-company-code" onSubmit={startRegistration}>
            <label>
              كود الشركة (للربط المباشر عند التسجيل)
              <input
                value={companyCode}
                onChange={(e) => setCompanyCode(e.target.value)}
                dir="ltr"
                required
                minLength={4}
                maxLength={80}
                placeholder="مثال: MT-XXXX-XXXX"
                autoComplete="off"
              />
            </label>
            {codeError && <p className="error" role="alert">{codeError}</p>}
            <button disabled={checkingCode}>{checkingCode ? "جاري التحقق…" : "التحقق والمتابعة بكود الشركة"}</button>
          </form>
        )}

        {(signInOptions?.selfService === false || message === "managed") && (
          <p className="access-hint">تواصل مع الإدارة لإنشاء حساب عبر دعوة الشركة أو كود الانضمام.</p>
        )}
      </section>
      <footer className="simple-login-footer">
        <a href="/privacy">الخصوصية</a>
        <span aria-hidden="true">·</span>
        <a href="/support">الدعم</a>
      </footer>
    </main>
  );
}

const homeSlides = [
  {
    id: "records",
    badge: "للأفراد والعائلة",
    title: "سجلك الطبي كامل، من أول زيارة",
    description:
      "ارفع الروشتات والتحاليل، راجعها تلقائيًا بالذكاء الاصطناعي أو الكول سنتر، وتابع أدويتك ومواعيدك من مكان واحد.",
    ctaLabel: "ابدأ الآن",
    ctaHref: "/v1/auth/login",
    tone: "warm",
    symbol: "✚",
    highlights: ["السجل الطبي والروشتات", "تحليل النتائج والتعارضات", "ملفات العائلة والمواعيد"],
  },
  {
    id: "emergency",
    badge: "بطاقة الطوارئ والعيادة",
    title: "ملخصك الطبي جاهز في ثوانٍ وقت الحاجة",
    description:
      "اختر البيانات التي تريد مشاركتها، اطبع بطاقة QR الثابتة للعيادة والطوارئ، وتحكّم في تفعيلها أو إيقافها في أي وقت.",
    ctaLabel: "جهّز بطاقتك",
    ctaHref: "/v1/auth/login",
    tone: "cool",
    symbol: "◈",
    highlights: ["فصيلة الدم والحساسية", "بطاقة QR ثابتة للعيادة", "رابط طوارئ آمن قابل للإيقاف"],
  },
  {
    id: "teams",
    badge: "للشركات والمستشفيات والكول سنتر",
    title: "بوابة موحّدة للشركات والأطباء والكول سنتر",
    description:
      "سجّل دخولك من مكان واحد وسيتم توجيهك تلقائيًا إلى مساحتك لإدارة العضويات، مراجعة الروشتات، ومتابعة المرضى.",
    ctaLabel: "دخول البوابة",
    ctaHref: "/v1/auth/login",
    tone: "indigo",
    symbol: "▦",
    highlights: ["إدارة عضويات الشركات", "بوابة الكول سنتر للمراجعة", "بوابة الطبيب والمستشفى"],
  },
];

function SignIn({ error, deepLink }) {
  const [slideIndex, setSlideIndex] = useState(deepLink?.slideIndex ?? 0);
  const [bannerOpen, setBannerOpen] = useState(true);
  const activeSlide = homeSlides[slideIndex];
  const primaryLoginHref = deepLink?.loginHref || "/v1/auth/login";

  useEffect(() => {
    if (deepLink?.isDeepLink) return;
    const timer = setInterval(() => {
      setSlideIndex((prev) => (prev + 1) % homeSlides.length);
    }, 6500);
    return () => clearInterval(timer);
  }, [deepLink?.isDeepLink]);

  const prevSlide = () => setSlideIndex((prev) => (prev - 1 + homeSlides.length) % homeSlides.length);
  const nextSlide = () => setSlideIndex((prev) => (prev + 1) % homeSlides.length);

  return (
    <div className="home-portal">
      {bannerOpen && (
        <div className="home-promo-bar">
          <span>
            سجّل دخولك بالبريد الإلكتروني وكلمة المرور وسيتم توجيهك تلقائيًا لمساحتك (فرد، شركة، كول سنتر، أو طبيب).
          </span>
          <a className="home-promo-cta" href="/v1/auth/login">
            سجّل الآن
          </a>
          <button
            type="button"
            className="home-promo-close"
            onClick={() => setBannerOpen(false)}
            aria-label="إغلاق الشريط"
          >
            ×
          </button>
        </div>
      )}

      <header className="home-navbar">
        <div className="home-navbar-inner">
          <div className="home-nav-start">
            <Brand />
            <nav className="home-nav-links" aria-label="التنقل الرئيسي">
              <a href="#individuals">للأفراد</a>
              <a href="#emergency-card">بطاقة الطوارئ</a>
              <a href="#organizations">للشركات والمستشفيات</a>
              <a href="/support">الدعم</a>
            </nav>
          </div>
          <div className="home-nav-actions">
            <a className="button home-btn-login" href={primaryLoginHref}>
              تسجيل الدخول
            </a>
            <a className="button home-btn-signup" href="/v1/auth/register">
              إنشاء حساب
            </a>
          </div>
        </div>
      </header>

      <main className="home-main">
        {error && (
          <div className="home-container" style={{ marginTop: "1rem" }}>
            <ErrorText error={error} />
          </div>
        )}

        <section className="home-hero-section" aria-label="أبرز خدمات mediTrust">
          <article className="home-hero-card" key={activeSlide.id}>
            <div className="home-hero-copy">
              <div className="home-hero-tabs" role="tablist" aria-label="اختر المساحة">
                {homeSlides.map((slide, idx) => (
                  <button
                    key={slide.id}
                    type="button"
                    role="tab"
                    aria-selected={idx === slideIndex}
                    className={`home-hero-tab${idx === slideIndex ? " is-active" : ""}`}
                    onClick={() => setSlideIndex(idx)}
                  >
                    {slide.badge}
                  </button>
                ))}
              </div>
              <span className="home-hero-badge">خيط السجل الطبي الموحّد</span>
              <h1>{activeSlide.title}</h1>
              <p>{activeSlide.description}</p>
              <div className="actions">
                <a className="button home-hero-cta" href={deepLink?.isDeepLink ? primaryLoginHref : activeSlide.ctaHref}>
                  {activeSlide.ctaLabel}
                </a>
                <a className="button home-hero-secondary" href="/v1/auth/register">
                  إنشاء حساب مجاني
                </a>
              </div>
            </div>
            <div className="home-hero-art">
              <div className="khait-preview-card" aria-label="معاينة خيط السجل الطبي">
                <div className="khait-preview-head">
                  <strong>{activeSlide.badge}</strong>
                  <span className="khait-preview-pill">موثّق وآمن</span>
                </div>
                <ul className="khait-thread-list">
                  {activeSlide.highlights.map((item, idx) => (
                    <li className="khait-thread-item" key={item}>
                      <span className="khait-thread-node" aria-hidden="true" />
                      <strong>{item}</strong>
                      <span>
                        {idx === 0
                          ? "متاح فورًا في سجلّك الموحّد"
                          : idx === 1
                            ? "مرتبط بالتاريخ المرضي والروشتات"
                            : "صلاحيات وصول واضحة وقابلة للتحكم"}
                      </span>
                    </li>
                  ))}
                </ul>
                <div className="khait-preview-foot">
                  <span>بوابة mediTrust · عربي RTL</span>
                  <bdi dir="ltr">QR · OIDC · TLS</bdi>
                </div>
              </div>
            </div>
          </article>
        </section>

        <section className="home-container home-section" id="individuals">
          <div className="home-section-head">
            <h2>كل ما تحتاجه لإدارة ملفك الصحي</h2>
            <p>أدوات واضحة وسريعة للأفراد والعائلة لمتابعة التاريخ الطبي بدقة.</p>
          </div>
          <div className="home-cards-grid">
            <article className="home-feature-card">
              <span className="home-card-icon" aria-hidden="true">▤</span>
              <h3>السجل الطبي والمستندات</h3>
              <p>ارفع صور أو ملفات PDF للروشتات والتحاليل، واستخرج البيانات تلقائيًا مع إمكانية التعديل والاعتماد.</p>
            </article>
            <article className="home-feature-card" id="emergency-card">
              <span className="home-card-icon" aria-hidden="true">✚</span>
              <h3>بطاقة الطوارئ و QR العيادة</h3>
              <p>أنشئ ملخصًا سريعًا للحساسية والأدوية وفصيلة الدم، واطبع كود QR للوصول الفوري عند الطبيب.</p>
            </article>
            <article className="home-feature-card">
              <span className="home-card-icon" aria-hidden="true">◎</span>
              <h3>ملفات العائلة والمواعيد</h3>
              <p>أضف ملفات أفراد العائلة، تابع نتائج التحاليل والتعارضات الدوائية، واحتفظ بمواعيدك الطبية.</p>
            </article>
          </div>
        </section>

        <section className="home-container home-section" id="organizations">
          <div className="home-org-banner">
            <div>
              <span className="home-hero-badge">دخول موحّد للجميع</span>
              <h2>للشركات، المستشفيات، وفرق الكول سنتر</h2>
              <p>
                لا حاجة لاختيار نوع الحساب — سجّل دخولك من صفحة الدخول الموحّدة وسينقلك النظام تلقائيًا إلى لوحة شركتك، بوابة الطبيب، أو بوابة الكول سنتر.
              </p>
            </div>
            <div className="actions">
              <a className="button home-btn-signup" href="/v1/auth/login">
                تسجيل الدخول الآن
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer className="home-footer">
        <div className="home-container home-footer-inner">
          <Brand />
          <div className="actions">
            <a href="/privacy">الخصوصية</a>
            <a href="/support">الدعم</a>
            <a href="/v1/auth/login">تسجيل الدخول</a>
          </div>
        </div>
      </footer>
    </div>
  );
}

function AccessPage() {
  const query = new URLSearchParams(location.search);
  const message = query.get("error");
  useEffect(() => {
    if (!message) {
      location.replace("/v1/auth/login");
    }
  }, [message]);

  if (!message) {
    return (
      <main className="simple-login-page">
        <section className="simple-login-card">
          <div className="simple-login-header">
            <Brand />
            <h1>جاري التحويل لتسجيل الدخول…</h1>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="simple-login-page">
      <section className="simple-login-card">
        <a className="quiet simple-login-back" href="/">← العودة للصفحة الرئيسية</a>
        <div className="simple-login-header">
          <Brand />
          <h1>تعذّر إتمام تسجيل الدخول</h1>
        </div>
        {message === "unavailable" && <p className="error" role="alert">خدمة تسجيل الدخول غير متاحة حاليًا. حاول مرة أخرى.</p>}
        {message === "callback" && <p className="error" role="alert">لم يكتمل تسجيل الدخول. حاول مرة أخرى.</p>}
        {message === "managed" && <p className="error" role="alert">تواصل مع الإدارة لإنشاء حساب أو تفعيل الدخول.</p>}
        {!["unavailable", "callback", "managed"].includes(message) && (
          <p className="error" role="alert">حدث خطأ أثناء تسجيل الدخول. حاول مرة أخرى.</p>
        )}
        <a className="button simple-login-submit" href="/v1/auth/login" style={{ marginTop: "1rem" }}>
          المحاولة مرة أخرى
        </a>
      </section>
    </main>
  );
}

function EntryForm({
  initial = {},
  onlyKind,
  disabled,
  onSave,
  caption = "حفظ في السجل",
}) {
  const [kind, setKind] = useState(onlyKind ?? initial.kind ?? "CONDITION");
  return (
    <form
      className="form"
      onSubmit={(event) => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        const details = { ...initial.details, ...Object.fromEntries(
          (keys[kind] ?? ["note"]).map((key) => [
            key,
            String(values.get(key) ?? "").trim() || null,
          ]),
        ) };
        onSave({
          kind,
          title: values.get("title"),
          details,
          occurredOn: values.get("date") || undefined,
        });
      }}
    >
      {!onlyKind && (
        <label>
          النوع
          <select
            value={kind}
            onChange={(event) => setKind(event.target.value)}
          >
            {kinds.map((key) => (
              <option value={key} key={key}>
                {label[key]}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        الاسم أو الوصف
        <input
          name="title"
          defaultValue={initial.title ?? ""}
          required
          maxLength={180}
        />
      </label>
      <div className="fields">
        {(keys[kind] ?? ["note"]).map((key) => (
          <label key={key}>
            {label[key]}
            <input
              name={key}
              defaultValue={initial.details?.[key] ?? ""}
              maxLength={500}
            />
          </label>
        ))}
      </div>
      <label>
        تاريخ المستند أو الواقعة
        <input type="date" name="date" defaultValue={initial.occurredOn?.slice(0, 10) ?? ""} />
      </label>
      <button disabled={disabled}>{caption}</button>
    </form>
  );
}

function ConfidenceBadge({ level }) {
  const meta = confidenceMeta[level];
  if (!meta) return null;
  return (
    <span
      style={{
        display: "inline-block",
        marginInlineStart: "0.4rem",
        padding: "0.05rem 0.45rem",
        borderRadius: "999px",
        fontSize: "0.75rem",
        fontWeight: 600,
        background: meta.bg,
        color: meta.color,
      }}
    >
      {meta.text}
    </span>
  );
}

function DocumentSourcePreview({ docId, mimeType }) {
  const [blobUrl, setBlobUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    let objectUrl = "";
    const controller = new AbortController();

    async function load() {
      setLoading(true);
      setError("");
      try {
        const url = `/v1/me/documents/${docId}/image`;
        let response = await fetch(url, {
          credentials: "same-origin",
          headers: { "X-Portal-Request": "1" },
          signal: controller.signal,
        });
        if (response.status === 401) {
          const refreshed = await refreshSession();
          if (refreshed) {
            response = await fetch(url, {
              credentials: "same-origin",
              headers: { "X-Portal-Request": "1" },
              signal: controller.signal,
            });
          }
        }
        if (!response.ok) {
          throw new Error(
            response.status === 401
              ? "انتهت الجلسة. يرجى تسجيل الدخول مرة أخرى لعرض الصورة."
              : "تعذّر تحميل صورة المستند الأصلية.",
          );
        }
        const blob = await response.blob();
        objectUrl = URL.createObjectURL(blob);
        if (active) {
          setBlobUrl(objectUrl);
          setLoading(false);
        } else {
          URL.revokeObjectURL(objectUrl);
        }
      } catch (err) {
        if (active && err?.name !== "AbortError") {
          setError(err?.message || "تعذّر تحميل صورة المستند الأصلية.");
          setLoading(false);
        }
      }
    }

    load();
    return () => {
      active = false;
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [docId, attempt]);

  if (loading) {
    return (
      <div
        className="source"
        style={{
          display: "grid",
          placeItems: "center",
          minHeight: "280px",
          padding: "1.5rem",
          color: "var(--muted)",
        }}
      >
        جاري تحميل صورة المستند الأصلية...
      </div>
    );
  }

  if (error || !blobUrl) {
    return (
      <div
        className="source"
        style={{
          display: "grid",
          placeItems: "center",
          gap: "0.75rem",
          minHeight: "240px",
          padding: "1.5rem",
          textAlign: "center",
        }}
      >
        <p className="error" role="alert" style={{ margin: 0 }}>
          {error || "تعذّر تحميل صورة المستند الأصلية."}
        </p>
        <div className="actions">
          <button
            type="button"
            className="secondary"
            onClick={() => setAttempt((n) => n + 1)}
          >
            إعادة تحميل الصورة
          </button>
          <a
            className="quiet"
            href={`/v1/me/documents/${docId}/image`}
            target="_blank"
            rel="noreferrer"
          >
            فتح في نافذة جديدة ↗
          </a>
        </div>
      </div>
    );
  }

  if (mimeType === "application/pdf") {
    return (
      <div className="source" style={{ display: "grid", gap: "0.5rem" }}>
        <iframe
          title="معاينة ملف PDF"
          src={blobUrl}
          style={{ width: "100%", minHeight: "480px", border: "1px solid var(--line)", borderRadius: "10px" }}
        />
        <a
          className="quiet"
          href={blobUrl}
          target="_blank"
          rel="noreferrer"
        >
          فتح ملف PDF في نافذة جديدة ↗
        </a>
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gap: "0.5rem" }}>
      <img
        className="source"
        src={blobUrl}
        alt="صورة المستند المرفوع"
        onError={() => setError("تعذّر عرض صورة المستند الأصلية.")}
      />
      <a
        className="quiet"
        href={`/v1/me/documents/${docId}/image`}
        target="_blank"
        rel="noreferrer"
      >
        فتح الصورة الأصلية في نافذة جديدة ↗
      </a>
    </div>
  );
}

function normalizeArabicDigits(value) {
  return String(value ?? "").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
}

function explainFrequencyAr(raw) {
  if (!raw) return "";
  const cleaned = normalizeArabicDigits(raw).replace(/\s+/g, " ").trim();
  const timesMap = { "1": "مرة واحدة يومياً", "2": "مرتين يومياً", "3": "3 مرات يومياً", "4": "4 مرات يومياً" };
  const spoonMatch = /^1\s*م\s*[×xX*]\s*([1-4])$/.exec(cleaned);
  if (spoonMatch) return `ملعقة واحدة ${timesMap[spoonMatch[1]]}`;
  const qtyTimesMatch = /^([1-4]|1\/2|½)\s*[×xX*]\s*([1-4])$/.exec(cleaned);
  if (qtyTimesMatch) {
    const qty = qtyTimesMatch[1] === "1" ? "جرعة/قرص واحد" : qtyTimesMatch[1] === "1/2" || qtyTimesMatch[1] === "½" ? "نصف جرعة/قرص" : `${qtyTimesMatch[1]} جرعات/أقراص`;
    return `${qty} ${timesMap[qtyTimesMatch[2]]}`;
  }
  const justTimesMatch = /^[×xX*]\s*([1-4])$/.exec(cleaned);
  if (justTimesMatch) return timesMap[justTimesMatch[1]];
  const abbr = cleaned.toUpperCase();
  if (abbr === "OD" || abbr === "QD") return "مرة واحدة يومياً";
  if (abbr === "BID") return "مرتين يومياً";
  if (abbr === "TID") return "3 مرات يومياً";
  if (abbr === "QID") return "4 مرات يومياً";
  if (abbr === "PRN") return "عند اللزوم";
  if (cleaned.includes("مساء")) return "مساءً (مرة يومياً عند المساء — يُفضّل التأكد من الصيدلي)";
  if (cleaned.includes("صباح")) return "صباحاً";
  return cleaned;
}

function explainRowForPatient(detectedType, row) {
  if (row?.plainExplanationAr) return row.plainExplanationAr;
  const d = row?.details || {};
  const title = row?.title || "بند غير واضح";
  if (detectedType === "PRESCRIPTION") {
    const parts = [title];
    if (d.strength) parts.push(`بتركيز ${d.strength}`);
    if (d.form) parts.push(`(${d.form})`);
    if (d.dose) parts.push(`— الجرعة: ${d.dose}`);
    if (d.frequency) parts.push(`— ${explainFrequencyAr(d.frequency)}`);
    if (d.duration) parts.push(`— المدة: ${d.duration}`);
    const missing = [];
    if (!d.form) missing.push("الشكل");
    if (!d.dose && !/×|x|X/.test(d.frequency || "")) missing.push("الجرعة");
    if (!d.duration) missing.push("المدة");
    if (missing.length) parts.push(`· غير واضح في المستند (${missing.join(" / ")}) — يحتاج مراجعة`);
    return parts.join(" ");
  }
  if (detectedType === "LAB_REPORT") {
    const val = [d.value, d.unit].filter(Boolean).join(" ");
    const flagText = (d.flag || "").toLowerCase();
    const outOfRange = /high|low|abnormal|elevated|critical|مرتفع|منخفض|غير طبيعي/.test(flagText);
    const inRange = /normal|within|طبيعي/.test(flagText);
    const statusText = outOfRange
      ? "خارج المعدل المرجعي — يُنصح بمراجعة طبيبك"
      : inRange
        ? "ضمن المعدل الطبيعي"
        : d.flag || "غير واضح — يحتاج مراجعة";
    return `${title}: ${val || "غير واضح"} — ${statusText}`;
  }
  return `${title}${d.impression ? ` — ${d.impression}` : d.note ? ` — ${d.note}` : ""}`;
}

function Review({ doc, run, onClose, onChangeMethod, onRequestHumanReview }) {
  const initialDetected = reviewTypes.includes(doc.draft?.detectedType)
    ? doc.draft.detectedType
    : doc.kind;
  const [detectedType, setDetectedType] = useState(initialDetected);
  const schemaVersion = doc.draft?.schemaVersion || "2.0";
  const activeFields = reviewFieldsByType[detectedType] ?? reviewFieldsByType.OTHER;
  const entryKind =
    detectedType === "PRESCRIPTION"
      ? "MEDICATION"
      : detectedType === "LAB_REPORT"
        ? "LAB_RESULT"
        : "CONDITION";
  const [rows, setRows] = useState(
    doc.draft?.rows?.length ? doc.draft.rows : [{}],
  );
  const [reviewed, setReviewed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [reviewError, setReviewError] = useState("");
  const needsTypeConfirmation = doc.status === "NEEDS_TYPE_CONFIRMATION";
  const readFailed = doc.status === "FAILED" || Boolean(doc.draft?.readFailed);
  const droppedRowCount = Number(doc.draft?.droppedRowCount || 0);
  const detectedEvidence = doc.draft?.detectedTypeEvidence || "";
  const typeChangedFromDraft = detectedType !== initialDetected;

  const confirmOrReextractType = async (reprocess) => {
    if (submitting) return;
    setReviewError("");
    setSubmitting(true);
    try {
      await run(async () => {
        try {
          await api(`/me/documents/${doc.id}/confirm-type`, {
            body: { version: doc.version, detectedType, reprocess },
          });
          onClose();
        } catch (err) {
          setReviewError(err?.message || "تعذّر تحديث نوع المستند.");
          throw err;
        }
      });
    } finally {
      setSubmitting(false);
    }
  };
  const methodLabel =
    doc.provider && !Object.hasOwn(processingNames, doc.provider) && !doc.provider.includes(":")
      ? doc.provider
      : processingNames[doc.requestedProvider] || "الذكاء الاصطناعي";
  return (
    <section className="panel">
      <header className="section-head">
        <div>
          <h2>مراجعة {label[detectedType] || label[doc.kind]}</h2>
          <small className="muted">
            {onChangeMethod
              ? `طريقة المراجعة الحالية: ${methodLabel} · إصدار المخطط: ${schemaVersion}`
              : `حالة المستند: ${label[doc.status] || doc.status}`}
          </small>
        </div>
        <div className="actions">
          {onChangeMethod && (
            <button
              type="button"
              className="secondary"
              onClick={() => onChangeMethod(doc)}
            >
              تغيير طريقة المراجعة
            </button>
          )}
          {onRequestHumanReview && (
            <button
              type="button"
              className="ghost"
              onClick={() => onRequestHumanReview(doc)}
            >
              مراجعة كول سنتر / طبيب
            </button>
          )}
          <button className="ghost" onClick={onClose}>
            إغلاق
          </button>
        </div>
      </header>
      <div className="review-grid">
        <DocumentSourcePreview docId={doc.id} mimeType={doc.mimeType} />
        <div>
          <p className="muted">
            راجع كل قيمة ووحدة على المستند الأصلي قبل الاعتماد. يمكنك تغيير نوع المستند المكتشف لإظهار الحقول المناسبة فقط.
          </p>
          {!readFailed && rows.length > 0 && (
            <div
              className="panel"
              style={{
                marginBottom: "1rem",
                background: "var(--surface-soft, #eef4fc)",
                border: "1px solid var(--line, #bcd4fa)",
                display: "grid",
                gap: "0.5rem",
              }}
            >
              <strong>ملخص مبسّط للقراءة</strong>
              <p style={{ margin: 0 }}>
                {doc.draft?.patientSummaryAr ||
                  (detectedType === "PRESCRIPTION"
                    ? `هذه روشتة تحتوي على ${rows.length} بند/أدوية. الحقول غير الواضحة معلّمة للمراجعة مع الطبيب أو الصيدلي.`
                    : detectedType === "LAB_REPORT"
                      ? `هذا تقرير تحليل يحتوي على ${rows.length} نتيجة/نتائج. راجع طبيبك لتفسير القيم طبياً.`
                      : `يحتوي المستند على ${rows.length} بند مستخرج. يرجى مراجعته مع طبيبك.`)}
              </p>
              <ul style={{ margin: 0, paddingInlineStart: "1.2rem", display: "grid", gap: "0.3rem" }}>
                {rows.map((row, idx) => (
                  <li key={`sum-${idx}`} dir="auto" style={{ unicodeBidi: "plaintext" }}>
                    {explainRowForPatient(detectedType, row)}
                  </li>
                ))}
              </ul>
              <small className="muted">
                هذا الشرح استرشادي فقط لتسهيل القراءة وليس تشخيصاً طبياً؛ البنود غير الواضحة تحتاج مراجعة مع طبيبك أو الصيدلي.
              </small>
            </div>
          )}
          {reviewError && (
            <p className="error" role="alert">
              {reviewError}
            </p>
          )}
          {readFailed ? (
            <div className="panel" role="alert">
              <p className="error">فشلت القراءة، يرجى المحاولة بصورة أوضح.</p>
              <p className="muted">
                {onChangeMethod
                  ? "أكثر من نصف الصفوف المستخرجة كانت فارغة أو غير مقروءة. التقط صورة أوضح للمستند أو استخدم خيار تغيير طريقة المراجعة."
                  : "أكثر من نصف الصفوف المستخرجة كانت فارغة أو غير مقروءة. يرجى التقاط صورة أوضح للمستند وإعادة الرفع."}
              </p>
              <div className="actions">
                {onChangeMethod && (
                  <button type="button" className="secondary" onClick={() => onChangeMethod(doc)}>
                    إعادة المحاولة / تغيير الطريقة
                  </button>
                )}
                <button type="button" className="ghost" onClick={onClose}>
                  إغلاق
                </button>
              </div>
            </div>
          ) : (
            <>
              {needsTypeConfirmation && (
                <div className="panel" role="alert" style={{ borderColor: "var(--warn, #d97706)", marginBottom: "1rem" }}>
                  <p>
                    <strong>تنبيه عدم تطابق نوع المستند:</strong> تم رفع المستند كـ ({label[doc.kind] || doc.kind})، بينما تشير القراءة إلى أنه ({label[initialDetected] || initialDetected}).
                  </p>
                  {detectedEvidence && (
                    <p className="muted">دليل من النص: «{detectedEvidence}»</p>
                  )}
                  <p className="muted">
                    تم إيقاف الاعتماد حتى تؤكد النوع الصحيح أو تغيّره لإعادة القراءة.
                  </p>
                  <div className="actions">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => confirmOrReextractType(typeChangedFromDraft)}
                    >
                      {typeChangedFromDraft ? "تغيير النوع وإعادة القراءة" : "تأكيد النوع والمتابعة للمراجعة"}
                    </button>
                    {!typeChangedFromDraft && (
                      <button
                        type="button"
                        className="secondary"
                        disabled={submitting}
                        onClick={() => confirmOrReextractType(true)}
                      >
                        إعادة القراءة بهذا النوع
                      </button>
                    )}
                  </div>
                </div>
              )}
              {droppedRowCount > 0 && (
                <p className="muted">
                  تم استبعاد {droppedRowCount} صف/صفوف فارغة أو عناوين نموذج تلقائياً.
                </p>
              )}
          <form
            className="form"
            onSubmit={async (event) => {
              event.preventDefault();
              if (submitting) return;
              const data = new FormData(event.currentTarget);
              const corrected = rows.map((_, i) => ({
                kind: entryKind,
                title: String(data.get(`title-${i}`) ?? "").trim(),
                occurredOn: data.get(`date-${i}`) || undefined,
                details: Object.fromEntries(
                  activeFields.map((key) => [
                    key,
                    String(data.get(`${key}-${i}`) ?? "").trim() || null,
                  ]),
                ),
              }));
              setReviewError("");
              setSubmitting(true);
              try {
                await run(async () => {
                  try {
                    await api(`/me/extractions/${doc.id}/approve`, {
                      body: { version: doc.version, detectedType, rows: corrected },
                    });
                    onClose();
                  } catch (err) {
                    setReviewError(err?.message || "تعذّر اعتماد المستند. يرجى المحاولة مرة أخرى.");
                    throw err;
                  }
                });
              } finally {
                setSubmitting(false);
              }
            }}
          >
            <label>
              نوع المستند المكتشف
              <select
                value={detectedType}
                onChange={(e) => {
                  setDetectedType(e.target.value);
                  setReviewed(false);
                }}
              >
                {reviewTypes.map((type) => (
                  <option key={type} value={type}>
                    {label[type]}
                  </option>
                ))}
              </select>
            </label>
            {typeChangedFromDraft && !needsTypeConfirmation && (
              <div className="actions">
                <button
                  type="button"
                  className="secondary"
                  disabled={submitting}
                  onClick={() => confirmOrReextractType(true)}
                >
                  إعادة القراءة كـ {label[detectedType]}
                </button>
              </div>
            )}
            {rows.map((row, i) => (
              <fieldset key={`${detectedType}-${i}`}>
                <legend>
                  {label[detectedType]} · بند {i + 1}
                </legend>
                <label>
                  <span>
                    {reviewTitleByType[detectedType] || "الاسم"}
                    <ConfidenceBadge level={row.fieldConfidence?.title} />
                  </span>
                  <input
                    name={`title-${i}`}
                    required
                    dir="auto"
                    maxLength={180}
                    defaultValue={row.title ?? ""}
                  />
                </label>
                <div className="fields">
                  {activeFields.map((key) => (
                    <label key={key}>
                      <span>
                        {label[key] || key}
                        <ConfidenceBadge level={row.fieldConfidence?.[key]} />
                      </span>
                      <input
                        name={`${key}-${i}`}
                        dir="auto"
                        maxLength={500}
                        defaultValue={row.details?.[key] ?? ""}
                      />
                    </label>
                  ))}
                </div>
                <label>
                  التاريخ
                  <input name={`date-${i}`} type="date" />
                </label>
              </fieldset>
            ))}
            <div className="actions">
              <button
                type="button"
                className="secondary"
                disabled={rows.length >= 16}
                onClick={() => setRows([...rows, {}])}
              >
                إضافة بند
              </button>
              <button
                type="button"
                className="secondary"
                disabled={rows.length <= 1}
                onClick={() => setRows(rows.slice(0, -1))}
              >
                حذف آخر بند
              </button>
            </div>
            <label className="check">
              <input
                type="checkbox"
                checked={reviewed}
                onChange={(e) => setReviewed(e.target.checked)}
              />{" "}
              راجعت البنود على المصدر
            </label>
            <div className="actions">
              <button disabled={!reviewed || submitting || needsTypeConfirmation}>
                {submitting ? "جارٍ الاعتماد..." : "اعتماد في السجل"}
              </button>
              <button
                type="button"
                className="ghost"
                disabled={submitting}
                onClick={async () => {
                  if (submitting) return;
                  setReviewError("");
                  setSubmitting(true);
                  try {
                    await run(async () => {
                      try {
                        await api(`/me/extractions/${doc.id}/reject`, {
                          body: { version: doc.version },
                        });
                        onClose();
                      } catch (err) {
                        setReviewError(err?.message || "تعذّر رفض المسودة. يرجى المحاولة مرة أخرى.");
                        throw err;
                      }
                    });
                  } finally {
                    setSubmitting(false);
                  }
                }}
              >
                رفض المسودة
              </button>
            </div>
          </form>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

function HealthFileQrPanel({
  card,
  userName,
  saving,
  onDownloadJson,
  onGoEmergency,
  onClose,
}) {
  const [qrPng, setQrPng] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    setQrPng("");
    if (!card?.active || !card?.url) return undefined;
    QRCode.toDataURL(card.url, {
      width: 400,
      margin: 3,
      errorCorrectionLevel: "M",
    })
      .then((rawQr) => {
        if (!active) return;
        const img = new Image();
        img.onload = () => {
          if (!active) return;
          try {
            const canvas = document.createElement("canvas");
            canvas.width = 520;
            canvas.height = 640;
            const ctx = canvas.getContext("2d");
            if (!ctx) {
              setQrPng(rawQr);
              return;
            }
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.strokeStyle = "#d5e0f0";
            ctx.lineWidth = 4;
            ctx.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);
            ctx.fillStyle = "#163569";
            ctx.font = "bold 24px sans-serif";
            ctx.textAlign = "center";
            ctx.fillText("mediTrust · الملف الصحي", canvas.width / 2, 54);
            const displayName = card.summary?.name || userName || "";
            let nextY = 86;
            if (displayName) {
              ctx.fillStyle = "#1f2937";
              ctx.font = "600 18px sans-serif";
              const words = displayName.trim().split(/\s+/);
              const lines = [];
              let current = "";
              for (const w of words) {
                const candidate = current ? `${current} ${w}` : w;
                if (ctx.measureText(candidate).width <= canvas.width - 64 || !current) {
                  current = candidate;
                } else {
                  lines.push(current);
                  current = w;
                }
              }
              if (current) lines.push(current);
              lines.slice(0, 2).forEach((ln) => {
                ctx.fillText(ln, canvas.width / 2, nextY);
                nextY += 24;
              });
            }
            if (card.summary?.bloodType) {
              ctx.fillStyle = "#991b1b";
              ctx.font = "bold 17px sans-serif";
              ctx.fillText(`فصيلة الدم: \u2066${card.summary.bloodType}\u2069`, canvas.width / 2, nextY + 4);
              nextY += 26;
            }
            ctx.drawImage(img, 60, Math.max(136, nextY + 6), 400, 400);
            ctx.fillStyle = "#4b5563";
            ctx.font = "16px sans-serif";
            ctx.fillText("امسح الرمز بالكاميرا لفتح الملف الصحي", canvas.width / 2, 578);
            setQrPng(canvas.toDataURL("image/png"));
          } catch {
            setQrPng(rawQr);
          }
        };
        img.onerror = () => {
          if (active) setQrPng(rawQr);
        };
        img.src = rawQr;
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [card?.active, card?.url, card?.summary?.name, card?.summary?.bloodType, userName]);

  return (
    <section className="panel" style={{ marginBottom: "1rem" }}>
      <header className="section-head">
        <div>
          <h2>الملف الصحي · كود QR</h2>
          <small className="muted">
            نزّل أو شارك صورة QR ليفتح الطبيب أو المسعف ملفك الصحي فورًا بالكاميرا.
          </small>
        </div>
        <button type="button" className="ghost" onClick={onClose}>
          إغلاق
        </button>
      </header>
      {card?.active && card?.url ? (
        <div style={{ display: "grid", gap: "0.75rem", justifyItems: "center" }}>
          {qrPng && (
            <img
              src={qrPng}
              alt="رمز QR للملف الصحي"
              style={{
                width: "260px",
                maxWidth: "100%",
                borderRadius: "12px",
                border: "1px solid var(--line)",
              }}
            />
          )}
          <div className="actions" style={{ justifyContent: "center" }}>
            {qrPng && (
              <a
                className="button"
                href={qrPng}
                download="meditrust-health-qr.png"
              >
                تنزيل صورة QR (PNG)
              </a>
            )}
            <button
              type="button"
              className="secondary"
              onClick={() => {
                navigator.clipboard?.writeText(card.url);
                setCopied(true);
                setTimeout(() => setCopied(false), 2500);
              }}
            >
              {copied ? "تم نسخ الرابط ✓" : "نسخ رابط الملف الصحي"}
            </button>
            <button
              type="button"
              className="ghost"
              onClick={onGoEmergency}
            >
              تعديل محتوى بطاقة QR
            </button>
            <button
              type="button"
              className="ghost"
              disabled={saving}
              onClick={onDownloadJson}
            >
              نسخة احتياطية (JSON)
            </button>
          </div>
        </div>
      ) : (
        <div style={{ display: "grid", gap: "0.6rem" }}>
          <p className="muted">
            لم يتم تفعيل كود QR لملفك الصحي بعد. فعّله الآن لتنزيل ومشاركة صورة QR الخاصة بك.
          </p>
          <div className="actions">
            <button type="button" onClick={onGoEmergency}>
              إنشاء وتفعيل كود QR الآن
            </button>
            <button
              type="button"
              className="ghost"
              disabled={saving}
              onClick={onDownloadJson}
            >
              نسخة احتياطية تقنية (JSON)
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function EmergencySettings({ card, run, userName }) {
  const [chosen, setChosen] = useState([]);
  const [options, setOptions] = useState({ items: [], next: null });
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(true);
  const [choiceError, setChoiceError] = useState(false);
  const [name, setName] = useState(card?.summary?.name || userName || "");
  const [bloodType, setBloodType] = useState(card?.summary?.bloodType || "");
  const [emergencyContact, setEmergencyContact] = useState(card?.summary?.emergencyContact || "");
  const [emergencyNotes, setEmergencyNotes] = useState(card?.summary?.emergencyNotes || "");
  const [shareName, setShareName] = useState(card?.active ? Boolean(card?.summary?.name) : Boolean(userName));
  const [shareBloodType, setShareBloodType] = useState(Boolean(card?.summary?.bloodType));
  const [shareEmergencyContact, setShareEmergencyContact] = useState(Boolean(card?.summary?.emergencyContact));
  const [shareEmergencyNotes, setShareEmergencyNotes] = useState(Boolean(card?.summary?.emergencyNotes));
  const [consent, setConsent] = useState(false);
  const [preview, setPreview] = useState(false);
  const [qr, setQr] = useState("");
  useEffect(() => {
    let active = true;
    setQr("");
    if (card?.url)
      QRCode.toDataURL(card.url, {
        width: 340,
        margin: 4,
        errorCorrectionLevel: "M",
      })
        .then((url) => {
          if (active) setQr(url);
        })
        .catch(() => {});
    return () => {
      active = false;
    };
  }, [card?.url]);
  async function loadChoices(q, after) {
    setBusy(true);
    setChoiceError(false);
    try {
      const result = await api(`/me/emergency/entries?${new URLSearchParams({ q, ...(after ? { after } : {}) })}`);
      setOptions((previous) => after ? { ...result, items: [...previous.items, ...result.items] } : result);
      setQuery(q);
    } catch {
      setChoiceError(true);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => { loadChoices(""); }, []);
  const selected = chosen;
  const selectedIds = new Set(chosen.map((row) => row.id));
  function choose(entry, add) {
    setChosen((previous) => add ? [...previous, entry] : previous.filter((row) => row.id !== entry.id));
    setConsent(false);
  }
  const publishedName = shareName ? name.trim() : "";
  const publishedBloodType = shareBloodType ? bloodType.trim() : "";
  const publishedContact = shareEmergencyContact ? emergencyContact.trim() : "";
  const publishedNotes = shareEmergencyNotes ? emergencyNotes.trim() : "";
  const willPublishSummary = [
    ...(publishedName ? [`الاسم: ${publishedName}`] : []),
    ...(publishedBloodType ? [`فصيلة الدم: \u2066${publishedBloodType}\u2069`] : []),
    ...(publishedContact ? [`رقم تواصل الطوارئ: ${publishedContact}`] : []),
    ...(publishedNotes ? [`ملاحظات الطوارئ: ${publishedNotes}`] : []),
    ...(chosen.length > 0 ? [`البنود الطبية المحددة (${number.format(chosen.length)})`] : []),
  ];
  const hasContent = willPublishSummary.length > 0;
  function publish(rotate = false) {
    run(async () => {
      try {
        await api("/me/emergency", {
          body: {
            ids: selected.map((row) => row.id),
            versions: selected.map((row) => row.version),
            name: publishedName,
            ...(publishedBloodType ? { bloodType: publishedBloodType } : {}),
            ...(publishedContact ? { emergencyContact: publishedContact } : {}),
            ...(publishedNotes ? { emergencyNotes: publishedNotes } : {}),
            consent,
            rotate,
          },
        });
      } catch (issue) {
        if (issue?.status === 403) {
          location.assign("/v1/auth/login?mode=individual&stepup=1&page=emergency");
          return;
        }
        throw issue;
      }
    });
  }
  return (
    <div className="two-col">
      <section className="panel">
        <h2>بيانات المشاركة</h2>
        <p className="muted">
          يمكن لأي شخص يمتلك نسخة من الرمز فتح الملخص المنشور. فعّل فقط الحقول والبنود التي ترغب في إتاحتها علنًا.
        </p>
        <div className="form">
          <div style={{ display: "grid", gap: "0.5rem", padding: "0.75rem", borderRadius: "10px", border: "1px solid var(--line)", background: "#fafcff" }}>
            <label className="check">
              <input
                type="checkbox"
                checked={shareName}
                onChange={(e) => { setShareName(e.target.checked); setConsent(false); }}
              />{" "}
              مشاركة الاسم على البطاقة
            </label>
            {shareName && (
              <input
                aria-label="اسم للعرض على البطاقة"
                value={name}
                onChange={(e) => { setName(e.target.value); setConsent(false); }}
                maxLength={120}
                placeholder="الاسم الكامل"
              />
            )}

            <label className="check">
              <input
                type="checkbox"
                checked={shareBloodType}
                onChange={(e) => { setShareBloodType(e.target.checked); setConsent(false); }}
              />{" "}
              مشاركة فصيلة الدم
            </label>
            {shareBloodType && (
              <select
                aria-label="فصيلة الدم"
                dir="ltr"
                value={bloodType}
                onChange={(e) => { setBloodType(e.target.value); setConsent(false); }}
              >
                <option value="">اختر فصيلة الدم</option>
                {["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((bt) => (
                  <option key={bt} value={bt}>{`\u2066${bt}\u2069`}</option>
                ))}
              </select>
            )}

            <label className="check">
              <input
                type="checkbox"
                checked={shareEmergencyContact}
                onChange={(e) => { setShareEmergencyContact(e.target.checked); setConsent(false); }}
              />{" "}
              مشاركة رقم تواصل للطوارئ (غير مفعّل افتراضيًا)
            </label>
            {shareEmergencyContact && (
              <input
                aria-label="رقم تواصل للطوارئ"
                value={emergencyContact}
                onChange={(e) => { setEmergencyContact(e.target.value); setConsent(false); }}
                dir="ltr"
                maxLength={120}
                placeholder="+20 1X XXXX XXXX"
              />
            )}

            <label className="check">
              <input
                type="checkbox"
                checked={shareEmergencyNotes}
                onChange={(e) => { setShareEmergencyNotes(e.target.checked); setConsent(false); }}
              />{" "}
              مشاركة ملاحظات طوارئ إضافية (غير مفعّل افتراضيًا)
            </label>
            {shareEmergencyNotes && (
              <input
                aria-label="ملاحظات طوارئ إضافية"
                value={emergencyNotes}
                onChange={(e) => { setEmergencyNotes(e.target.value); setConsent(false); }}
                maxLength={400}
                placeholder="مثال: اسم قريب أو تنبيه هام للمسعف"
              />
            )}
          </div>

          <form className="filter-form" onSubmit={(event) => {
            event.preventDefault();
            loadChoices(new FormData(event.currentTarget).get("q").trim());
          }}>
            <label>ابحث عن بند طبي للطوارئ <input type="search" name="q" maxLength={120} /></label>
            <button disabled={busy}>بحث</button>
          </form>
          {busy && <p role="status">جاري تحميل البنود…</p>}
          {choiceError && <p className="error" role="alert">تعذّر تحميل البنود. حاول البحث مرة أخرى.</p>}
          {!busy && !choiceError && !options.items.length && <Empty>لا توجد بنود مطابقة. عدّل البحث أو أضف بندًا في السجل الطبي.</Empty>}
          {options.items.map((entry) => (
            <label key={entry.id} className="check">
              <input
                type="checkbox"
                checked={selectedIds.has(entry.id)}
                disabled={chosen.length === 20 && !selectedIds.has(entry.id)}
                onChange={(event) => choose(entry, event.target.checked)}
              />{" "}
              {label[entry.kind]} · {entry.title}
            </label>
          ))}
          {options.next && <button className="secondary" disabled={busy} onClick={() => loadChoices(query, options.next)}>عرض بنود أقدم</button>}
          {chosen.length > 0 && <div className="actions" aria-label="البنود المحددة">
            {chosen.map((entry) => <button key={entry.id} className="ghost" onClick={() => choose(entry, false)} aria-label={`إزالة ${entry.title} من الملخص`}>{entry.title} ×</button>)}
          </div>}

          <div
            style={{
              padding: "0.75rem 0.9rem",
              borderRadius: "10px",
              background: "#edf3fc",
              border: "1px solid #c3d6f2",
            }}
          >
            <strong style={{ display: "block", marginBottom: "0.35rem" }}>
              ما سيظهر علنًا عبر رابط بطاقة الطوارئ:
            </strong>
            {willPublishSummary.length ? (
              <ul style={{ margin: 0, paddingInlineStart: "1.2rem", display: "grid", gap: "0.2rem" }}>
                {willPublishSummary.map((item) => <li key={item}>{item}</li>)}
              </ul>
            ) : (
              <small className="muted">لم تختر أي بيانات للمشاركة بعد.</small>
            )}
          </div>

          <label className="check">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
            />{" "}
            أوافق على إتاحة البيانات المذكورة أعلاه علنًا عبر رابط بطاقة الطوارئ
          </label>
          <div className="actions">
            <button
              className="secondary"
              disabled={!hasContent}
              onClick={() => setPreview(!preview)}
            >
              {preview ? "إخفاء المعاينة" : "معاينة الملخص"}
            </button>
            <button
              disabled={!consent || !hasContent}
              onClick={() => publish()}
            >
              {card?.active ? "تحديث الملخص" : "تفعيل البطاقة"}
            </button>
          </div>
          {preview && (
            <CardSummary
              data={{
                name: publishedName || undefined,
                bloodType: publishedBloodType || undefined,
                emergencyContact: publishedContact || undefined,
                emergencyNotes: publishedNotes || undefined,
                entries: selected.map((entry) => ({
                  ...entry,
                  dose: entry.details?.dose,
                  reviewedAt: entry.editedAt ?? entry.createdAt,
                  source: entry.documentId
                    ? "DOCUMENT_REVIEW"
                    : "SELF_REPORTED",
                })),
              }}
            />
          )}
          <a className="quiet" href="/v1/auth/login?mode=individual&stepup=1">
            إعادة التحقق عند طلب المصادقة
          </a>
        </div>
      </section>
      <section className="panel">
        <header className="section-head">
          <h2>بطاقة الطوارئ</h2>
          <span className={`badge ${card?.active ? "active" : ""}`}>
            {card?.active ? "مفعّلة" : "غير مفعّلة"}
          </span>
        </header>
        {card?.active && qr ? (
          <>
            <div className="print-card">
              <strong>mediTrust · بطاقة طوارئ</strong>
              <img src={qr} alt="رمز QR لملخص الطوارئ" />
              <p>امسح الرمز بكاميرا الهاتف</p>
            </div>
            <p className="muted">آخر نشر · {day(card.publishedAt)}</p>
            <p className="muted">
              {card.lastOpenedAt
                ? `آخر فتح للبطاقة · ${dateTime(card.lastOpenedAt)} (${number.format(card.openedCount || 1)} مرة)`
                : "لم يتم فتح البطاقة عبر الرابط العام بعد."}
            </p>
            <CardSummary data={card.summary} />
            <div className="actions">
              <button onClick={() => window.print()}>طباعة أو حفظ PDF</button>
              {qr && <a className="button secondary" href={qr} download="my-emergency-qr.png">تنزيل QR</a>}
              <button
                className="secondary"
                disabled={!consent || !hasContent}
                onClick={() => publish(true)}
              >
                استبدال الرمز
              </button>
              <button
                className="ghost danger"
                onClick={() => {
                  if (window.confirm("هل تريد إيقاف الرابط لجميع النسخ المطبوعة؟"))
                    run(() => api("/me/emergency/revoke", { body: {} }));
                }}
              >
                إيقاف المشاركة
              </button>
            </div>
          </>
        ) : (
          <Empty>لم تُنشئ بطاقة طوارئ بعد — اختر البيانات المطلوبة من القسم المجاور ثم اضغط «تفعيل البطاقة».</Empty>
        )}
      </section>
    </div>
  );
}

function InvitationCode({ invitation, onClose }) {
  const [status, setStatus] = useState("");
  return (
    <section className="panel" aria-label="كود الدعوة">
      <h3>كود الدعوة</h3>
      <p>الكود صالح لمرة واحدة لحد {day(invitation.expiresAt)}. شاركه مع <bdi>{invitation.email}</bdi>.</p>
      <input aria-label="كود الدعوة" value={invitation.token} readOnly dir="ltr" onFocus={(event) => event.currentTarget.select()} />
      <div className="actions">
        <button type="button" className="secondary" onClick={async () => {
          try {
            await navigator.clipboard.writeText(invitation.token);
            setStatus("تم نسخ الكود.");
          } catch {
            setStatus("حدد الكود وانسخه من الحقل.");
          }
        }}>نسخ الكود</button>
        <button type="button" className="ghost" onClick={onClose}>إغلاق</button>
      </div>
      {status && <small role="status">{status}</small>}
    </section>
  );
}

function Company({
  mode,
  run,
  requests,
  companies,
  queue,
  page,
  navigate,
  saving,
}) {
  const [selected, setSelected] = useState("");
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [query, setQuery] = useState("");
  const [state, setState] = useState("all");
  const [issued, setIssued] = useState(null);
  const company =
    companies.find((item) => item.companyId === selected) ?? companies[0];
  const base = company && "/companies/" + company.companyId;
  const scoped = data?.base === base ? data : null;

  async function load(path) {
    const [overview, members, invites] = await Promise.all([
      api(path + "/overview"),
      api(path + "/memberships"),
      api(path + "/invitations"),
    ]);
    return { base: path, overview, members, invites };
  }

  useEffect(() => {
    let active = true;
    setData(null);
    setError(null);
    setQuery("");
    setState("all");
    setIssued(null);
    if (base)
      load(base)
        .then((value) => {
          if (active) setData(value);
        })
        .catch((issue) => {
          if (active) setError(issue);
        });
    return () => {
      active = false;
    };
  }, [base]);
  useEffect(() => {
    setQuery("");
    setState("all");
    setIssued(null);
  }, [page]);

  if (mode === "operations")
    return (
      <>
        <SectionTitle
          title="طلبات الشركات"
          detail="فعّل الشركة وجهّز دعوة أول مسؤول."
        />
        <div className="stat-grid company-stats">
          <Stat
            icon="▣"
            label="طلبات تفعيل"
            value={queue.filter((item) => item.status === "PENDING").length}
          />
          <Stat
            icon="✉"
            tone="amber"
            label="بانتظار مسؤول"
            value={queue.filter((item) => item.status === "ACTIVE").length}
          />
        </div>
        <section className="panel company-panel">
          <h2>قائمة الطلبات</h2>
          {!queue.length && <Empty>لا توجد طلبات معلّقة.</Empty>}
          {queue.map((item) => (
            <div className="record" key={item.id}>
              <div>
                <strong>{item.name}</strong>
                <small>{day(item.createdAt)}</small>
              </div>
              <div className="actions">
                <button disabled={saving} onClick={() => run(async () => {
                  setIssued(await api(`/operations/companies/${item.id}/activate`, { body: { delivery: "manual" } }));
                })}>{item.status === "ACTIVE" ? "تجديد كود المسؤول" : "تفعيل وإنشاء كود"}</button>
                <button className="secondary" disabled={saving} onClick={() => run(async () => {
                  await api(`/operations/companies/${item.id}/activate`, { body: { delivery: "email" } });
                  setIssued(null);
                })}>إرسال بالبريد</button>
              </div>
            </div>
          ))}
        </section>
        {issued?.token && <InvitationCode key={issued.id} invitation={issued} onClose={() => setIssued(null)} />}
      </>
    );

  if (page === "call-center" && !base)
    return (
      <>
        <SectionTitle
          title="بوابة الكول سنتر"
          detail="الوصول مقتصر على أعضاء الكول سنتر أو مسؤولي الشركة."
        />
        <section className="panel">
          <p className="error" role="alert">
            يتطلب دخول بوابة الكول سنتر عضوية نشطة بدور كول سنتر أو مسؤول شركة.
          </p>
        </section>
      </>
    );

  const companyTabTitles = {
    overview: "لوحة الشركة",
    members: "دليل الأعضاء",
    invitations: "إدارة الدعوات",
    settings: "إعدادات بوابة الشركة",
    membership: "طلبات تسجيل الشركات",
  };

  if (page !== "membership" && !base)
    return (
      <>
        <SectionTitle
          title={companyTabTitles[page] || "مساحة الشركة"}
          detail="الوصول لهذه الصفحة يتطلب عضوية مسؤول نشطة في شركة مفعّلة."
        />
        <section className="panel">
          <p className="notice" role="status">
            حسابك غير مرتبط حالياً بأي شركة مفعّلة بصلاحية مسؤول، لذلك لا يمكن عرض «{companyTabTitles[page] || "هذه الصفحة"}». يمكنك تقديم طلب تسجيل شركة أو قبول دعوة إدارة.
          </p>
          <div className="actions">
            <button type="button" onClick={() => navigate("membership")}>
              الانتقال إلى طلبات تسجيل الشركات
            </button>
          </div>
        </section>
      </>
    );

  if (page === "membership")
    return (
      <>
        <SectionTitle
          title="طلبات تسجيل الشركات"
          detail="تابع طلب التفعيل واقبل دعوة إدارة الشركة."
        />
        <div className="overview-columns">
          <section className="panel">
            <h2>الشركات اللي قدمت طلبات لها</h2>
            {!requests.length && <Empty>لا توجد طلبات تسجيل حتى الآن.</Empty>}
            {requests.map((item) => (
              <div className="record" key={item.id}>
                <strong>{item.name}</strong>
                <span className="badge">{label[item.status]}</span>
              </div>
            ))}
            <h3>قبول دعوة الإدارة</h3>
            <InviteForm run={run} />
          </section>
          <section className="panel">
            <h2>طلب تسجيل شركة</h2>
            <form
              className="form"
              onSubmit={(event) => {
                event.preventDefault();
                const form = event.currentTarget;
                run(async () => {
                  await api("/company-requests", {
                    body: { name: new FormData(form).get("name") },
                  });
                  form.reset();
                });
              }}
            >
              <label>
                اسم الشركة
                <input name="name" required minLength={2} maxLength={120} />
              </label>
              <button disabled={saving}>إرسال طلب التفعيل</button>
            </form>
          </section>
        </div>
      </>
    );

  const title = {
    overview: "لوحة الشركة",
    members: "دليل الأعضاء",
    invitations: "إدارة الدعوات",
    settings: "إعدادات بوابة الشركة",
  }[page];
  const shown = scoped?.overview;
  const filter = (email) =>
    email.toLowerCase().includes(query.trim().toLowerCase());
  const inviteState = (item) =>
    item.consumedAt
      ? "accepted"
      : item.revokedAt
        ? "revoked"
        : new Date(item.expiresAt) <= new Date()
          ? "expired"
          : "pending";
  const inviteLabels = {
    pending: "قيد الانتظار",
    accepted: "مقبولة",
    revoked: "ملغاة",
    expired: "منتهية",
  };

  return (
    <>
      <SectionTitle
        title={title}
        detail={
          shown?.company.portalLabel ||
          shown?.company.name ||
          company.company.name
        }
        action={
          page === "overview" ? (
            <button onClick={() => navigate("invitations")}>إرسال دعوة</button>
          ) : undefined
        }
      />
      <div className="company-toolbar">
        <label>
          الشركة
          <select
            value={company.companyId}
            disabled={saving}
            onChange={(event) => setSelected(event.target.value)}
          >
            {companies.map((item) => (
              <option key={item.companyId} value={item.companyId}>
                {item.company.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <ErrorText
        error={error}
        mfaUrl={error?.status === 403 ? "/v1/auth/login?mode=company&stepup=1" : null}
      />
      {!scoped ? (
        !error && (
          <section className="panel">
            <Empty>جاري تحميل بيانات الشركة…</Empty>
          </section>
        )
      ) : (
        <>
          {page === "overview" && (
            <div className="portal-overview">
              <div className="stat-grid company-stats">
                <Stat
                  icon="◇"
                  label="أعضاء نشطون"
                  value={shown.active}
                  onClick={() => navigate("members")}
                />
                <Stat
                  icon="✉"
                  tone="amber"
                  label="دعوات معلّقة"
                  value={shown.pending}
                  onClick={() => navigate("invitations")}
                />
                <Stat
                  icon="○"
                  tone="blue"
                  label="عضويات منتهية"
                  value={shown.ended}
                  onClick={() => navigate("members")}
                />
              </div>
              <div className="overview-columns">
                <Activity items={shown.activity} title="آخر عمليات الشركة" />
                <section className="panel">
                  <h2>بيانات البوابة وكود التسجيل</h2>
                  <p>{shown.company.portalLabel || shown.company.name}</p>
                  {shown.company.supportEmail && (
                    <p dir="ltr">{shown.company.supportEmail}</p>
                  )}
                  {shown.company.joinCode && (
                    <div className="record" style={{ marginTop: "0.75rem" }}>
                      <div>
                        <small>كود الشركة لإنشاء حسابات الموظفين</small>
                        <strong dir="ltr">{shown.company.joinCode}</strong>
                      </div>
                      <div className="actions">
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => navigator.clipboard?.writeText(shown.company.joinCode)}
                        >
                          نسخ الكود
                        </button>
                        <button
                          type="button"
                          className="ghost"
                          disabled={saving}
                          onClick={() => {
                            if (!window.confirm("تجديد كود الشركة؟ الكود القديم سيتوقف فورًا.")) return;
                            run(async () => {
                              await api(`${base}/join-code/rotate`, { body: {} });
                              setData(await load(base));
                            });
                          }}
                        >
                          تجديد الكود
                        </button>
                      </div>
                    </div>
                  )}
                  <button
                    className="secondary company-panel"
                    onClick={() => navigate("settings")}
                  >
                    تعديل الإعدادات
                  </button>
                </section>
              </div>
            </div>
          )}
          {page === "call-center" && company && (
            <CallCenterWorkspace api={api} run={run} saving={saving} />
          )}
          {page === "members" && (
            <section className="panel">
              <h2>الأعضاء</h2>
              <div className="filter-form">
                <label>
                  البحث بالبريد
                  <input
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </label>
                <label>
                  حالة العضوية
                  <select
                    value={state}
                    onChange={(event) => setState(event.target.value)}
                  >
                    <option value="all">الكل</option>
                    <option value="active">نشطة</option>
                    <option value="ended">منتهية</option>
                  </select>
                </label>
              </div>
              {scoped.members
                .filter(
                  (item) =>
                    filter(item.user.email) &&
                    (state === "all" ||
                      (state === "ended") === Boolean(item.endedAt)),
                )
                .map((item) => (
                  <div className="record" key={item.id}>
                    <div>
                      <strong dir="ltr">{item.user.email}</strong>
                      <small>
                        {item.endedAt ? "عضوية منتهية" : "عضوية نشطة"} ·{" "}
                        {day(item.joinedAt)}
                      </small>
                    </div>
                    {!item.endedAt && (
                      <button
                        disabled={saving}
                        className="ghost danger"
                        onClick={() => {
                          if (window.confirm("إنهاء العضوية؟"))
                            run(async () => {
                              await api(
                                base + "/memberships/" + item.id + "/end",
                                { body: {} },
                              );
                              setData(await load(base));
                            });
                        }}
                      >
                        إنهاء
                      </button>
                    )}
                  </div>
                ))}
              {!scoped.members.some(
                (item) =>
                  filter(item.user.email) &&
                  (state === "all" ||
                    (state === "ended") === Boolean(item.endedAt)),
              ) && <Empty>لا يوجد أعضاء مطابقون للتصفية.</Empty>}
            </section>
          )}
          {page === "invitations" && (
            <div className="overview-columns">
              <section className="panel">
                <h2>متابعة الدعوات</h2>
                <div className="filter-form">
                  <label>
                    البحث بالبريد
                    <input
                      type="search"
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                    />
                  </label>
                  <label>
                    حالة الدعوة
                    <select
                      value={state}
                      onChange={(event) => setState(event.target.value)}
                    >
                      <option value="all">الكل</option>
                      {Object.entries(inviteLabels).map(([key, value]) => (
                        <option key={key} value={key}>
                          {value}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {scoped.invites
                  .filter(
                    (item) =>
                      filter(item.email) &&
                      (state === "all" || state === inviteState(item)),
                  )
                  .map((item) => (
                    <div className="record" key={item.id}>
                      <div>
                        <strong dir="ltr">{item.email}</strong>
                        <small>تنتهي · {day(item.expiresAt)}</small>
                      </div>
                      <div className="actions">
                        <span className="badge">{inviteLabels[inviteState(item)]}</span>
                        {inviteState(item) === "pending" && <button className="ghost danger" disabled={saving} onClick={() => {
                          if (!window.confirm("إلغاء الدعوة؟ الكود الحالي هيبطل فورًا.")) return;
                          run(async () => {
                            await api(`${base}/invitations/${item.id}/revoke`, { body: {} });
                            setIssued((previous) => previous?.id === item.id ? null : previous);
                            setData(await load(base));
                          });
                        }}>إلغاء الدعوة</button>}
                      </div>
                    </div>
                  ))}
                {!scoped.invites.some(
                  (item) =>
                    filter(item.email) &&
                    (state === "all" || state === inviteState(item)),
                ) && <Empty>لا توجد دعوات مطابقة للتصفية.</Empty>}
              </section>
              <section className="panel">
                <h2>دعوة عضو</h2>
                <form
                  className="form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const form = event.currentTarget;
                    const fields = new FormData(form);
                    run(async () => {
                      const invitation = await api(base + "/invitations", {
                        body: { email: fields.get("email"), delivery: fields.get("delivery"), role: fields.get("role") || "MEMBER" },
                      });
                      setIssued(invitation.token ? { ...invitation, scope: base } : null);
                      form.reset();
                      setData(await load(base));
                    });
                  }}
                >
                  <label>
                    بريد العضو
                    <input name="email" type="email" required />
                  </label>
                  <label>
                    الدور
                    <select name="role" defaultValue="MEMBER">
                      <option value="MEMBER">عضو (فرد)</option>
                      <option value="CALL_CENTER">موظف كول سنتر</option>
                      <option value="DOCTOR">طبيب (خيار إضافي / مستشفى)</option>
                    </select>
                  </label>
                  <label>
                    طريقة التسليم
                    <select name="delivery" defaultValue="manual">
                      <option value="manual">كود للتسليم المباشر</option>
                      <option value="email">إرسال بالبريد</option>
                    </select>
                  </label>
                  <button disabled={saving}>إنشاء دعوة</button>
                  <a className="quiet" href="/v1/auth/login?mode=company">إعادة التحقق بخطوتين</a>
                </form>
                {issued?.scope === base && <InvitationCode key={issued.id} invitation={issued} onClose={() => setIssued(null)} />}
              </section>
            </div>
          )}
          {page === "settings" && (
            <section className="panel company-settings" key={base}>
              <h2>هوية مساحة الشركة</h2>
              <p className="muted">
                الاسم ولون الهوية وبريد الدعم يظهروا للأعضاء النشطين في مساحة
                الشركة.
              </p>
              <form
                className="form"
                onSubmit={(event) => {
                  event.preventDefault();
                  const values = new FormData(event.currentTarget);
                  const body = Object.fromEntries(
                    [...values].filter(([, value]) => String(value).trim()),
                  );
                  run(async () => {
                    await api(base + "/settings", { body });
                    setData(await load(base));
                  });
                }}
              >
                <label>
                  اسم العرض
                  <input
                    name="portalLabel"
                    defaultValue={shown.company.portalLabel ?? ""}
                    maxLength={100}
                    placeholder={shown.company.name}
                  />
                </label>
                <label>
                  بريد الدعم
                  <input
                    name="supportEmail"
                    type="email"
                    defaultValue={shown.company.supportEmail ?? ""}
                  />
                </label>
                <label>
                  لون الهوية
                  <input
                    name="accentColor"
                    type="color"
                    defaultValue={shown.company.accentColor ?? "#163569"}
                  />
                </label>
                <button disabled={saving}>حفظ الإعدادات</button>
                <a className="quiet" href="/v1/auth/login?mode=company">
                  إعادة التحقق من الحساب
                </a>
              </form>
            </section>
          )}
        </>
      )}
    </>
  );
}

function InviteForm({ run }) {
  return (
    <form
      className="form"
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        run(async () => {
          await api("/invitations/accept", {
            body: { token: String(new FormData(form).get("token")).trim() },
          });
          form.reset();
        });
      }}
    >
      <label>
        كود الدعوة
        <input
          name="token"
          required
          minLength={43}
          maxLength={43}
          dir="ltr"
          autoComplete="off"
        />
      </label>
      <button className="secondary">قبول الدعوة</button>
    </form>
  );
}

const processingNames = {
  manual: "مراجعة يدوية",
  local: "موديل محلي على خادم البوابة",
  openai: "OpenAI (ChatGPT)",
  claude: "Claude (Anthropic)",
  gemini: "Google Gemini",
};

const personalModelDefaults = {
  gemini: "gemini-3.5-flash",
  openai: "gpt-4o-mini",
  claude: "claude-sonnet-4-5",
};

function ReportAiAssistant({ documents, saving, canManageModels = false }) {
  const [items, setItems] = useState([]);
  const [quota, setQuota] = useState(null);
  const [models, setModels] = useState([]);
  const [savedConfig, setSavedConfig] = useState(null);
  const [aiModelId, setAiModelId] = useState("");
  const [usePersonalKey, setUsePersonalKey] = useState(false);
  const [showPersonalForm, setShowPersonalForm] = useState(false);
  const [personalProvider, setPersonalProvider] = useState("gemini");
  const [personalModelId, setPersonalModelId] = useState("gemini-3.5-flash");
  const [personalApiKey, setPersonalApiKey] = useState("");
  const [savingConfig, setSavingConfig] = useState(false);
  const [configNotice, setConfigNotice] = useState(null);
  const [showQuotaRequest, setShowQuotaRequest] = useState(false);
  const [requestedQuota, setRequestedQuota] = useState("20");
  const [quotaNote, setQuotaNote] = useState("");
  const [requestingQuota, setRequestingQuota] = useState(false);
  const [quotaNotice, setQuotaNotice] = useState(null);
  const [question, setQuestion] = useState("");
  const [documentId, setDocumentId] = useState("");
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState(null);

  useEffect(() => {
    let active = true;
    api("/me/ai-questions")
      .then((res) => {
        if (!active) return;
        setItems(res.items ?? []);
        setQuota(res.quota ?? null);
        const list = res.availableModels ?? [];
        setModels(list);
        const cfg = res.savedConfig ?? null;
        setSavedConfig(cfg);
        if (cfg?.personalProvider) {
          setPersonalProvider(cfg.personalProvider);
          setPersonalModelId(cfg.personalModelId || personalModelDefaults[cfg.personalProvider] || "");
        }
        if (cfg?.usePersonalKey && cfg?.hasPersonalKey) {
          setUsePersonalKey(true);
        }
        const preferred = cfg?.selectedModelId && list.some((m) => m.id === cfg.selectedModelId)
          ? cfg.selectedModelId
          : (list[0]?.id || "");
        if (preferred) setAiModelId((prev) => prev || preferred);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [documents.length]);

  const aiEligible = quota?.aiEligible !== false;
  const isUnlimited = Boolean(quota?.unlimited);
  const remaining = quota?.remainingToday ?? 0;
  const usingPersonalActive = Boolean(canManageModels && usePersonalKey && savedConfig?.hasPersonalKey && savedConfig?.personalProvider);
  const canAsk = !saving && !asking && documents.length > 0 && aiEligible && (isUnlimited || usingPersonalActive || remaining > 0);

  async function savePersonalModel(event) {
    event.preventDefault();
    if (savingConfig) return;
    setSavingConfig(true);
    setAskError(null);
    setConfigNotice(null);
    try {
      const updated = await api("/me/ai-config", {
        body: {
          personalProvider,
          personalModelId: personalModelId.trim() || personalModelDefaults[personalProvider],
          ...(personalApiKey.trim() ? { apiKey: personalApiKey.trim() } : {}),
          usePersonalKey: true,
        },
      });
      setSavedConfig(updated);
      setUsePersonalKey(Boolean(updated.usePersonalKey));
      setPersonalApiKey("");
      setShowPersonalForm(false);
      setConfigNotice("تم حفظ الموديل وتشفير الـ API Key في قاعدة البيانات لحسابك.");
    } catch (err) {
      setAskError(err?.message || "تعذّر حفظ إعدادات الموديل الشخصي.");
    } finally {
      setSavingConfig(false);
    }
  }

  async function clearPersonalModel() {
    if (savingConfig) return;
    setSavingConfig(true);
    setAskError(null);
    setConfigNotice(null);
    try {
      const updated = await api("/me/ai-config", { body: { clearApiKey: true, usePersonalKey: false } });
      setSavedConfig(updated);
      setUsePersonalKey(false);
      setConfigNotice("تم حذف المفتاح الشخصي والعودة لموديل الإدارة الرئيسي.");
    } catch (err) {
      setAskError(err?.message || "تعذّر حذف المفتاح الشخصي.");
    } finally {
      setSavingConfig(false);
    }
  }

  async function submitQuotaRequest(event) {
    event.preventDefault();
    if (requestingQuota) return;
    setRequestingQuota(true);
    setAskError(null);
    setQuotaNotice(null);
    try {
      const msg = `أطلب زيادة الحد اليومي لأسئلة الذكاء الاصطناعي إلى ${requestedQuota} سؤال/يوم.${quotaNote.trim() ? ` ملاحظة: ${quotaNote.trim()}` : ""}`;
      await api("/me/support", { body: { kind: "QUOTA_INCREASE", message: msg } });
      setQuotaNotice("تم إرسال طلب زيادة الأسئلة إلى الأدمن بنجاح.");
      setShowQuotaRequest(false);
      setQuotaNote("");
    } catch (err) {
      setAskError(err?.message || "تعذّر إرسال الطلب للإدارة.");
    } finally {
      setRequestingQuota(false);
    }
  }

  const activeButtonName = !canManageModels
    ? "المساعد الطبي"
    : usingPersonalActive
      ? `${savedConfig.personalProvider} (موديلي المحفوظ)`
      : (models.find((m) => m.id === aiModelId)?.name || "الموديل الرئيسي");

  return (
    <section className="panel">
      <h2>اسأل الذكاء الاصطناعي عن تقاريرك</h2>
      {!aiEligible && (
        <p className="notice" role="status">
          خدمة أسئلة الذكاء الاصطناعي متاحة لعضويات Gold و Diamond فقط.
        </p>
      )}
      {quota && aiEligible && (
        <small>
          {isUnlimited
            ? "عضوية Diamond · أسئلة ذكاء اصطناعي غير محدودة"
            : canManageModels
              ? `المتبقي اليوم (الإدارة): ${number.format(quota.remainingToday)} من ${number.format(quota.dailyLimit)} أسئلة`
              : `عضوية Gold · المتبقي اليوم: ${number.format(quota.remainingToday)} من ${number.format(quota.dailyLimit)} أسئلة`}
        </small>
      )}
      <div className="actions" style={{ marginTop: "0.5rem", marginBottom: "0.75rem" }}>
        <button type="button" className="secondary" onClick={() => setShowQuotaRequest((v) => !v)}>
          {showQuotaRequest ? "إغلاق طلب الزيادة" : "طلب زيادة عدد الأسئلة من الأدمن"}
        </button>
        {canManageModels && (
          <button type="button" className="ghost" onClick={() => setShowPersonalForm((v) => !v)}>
            {savedConfig?.hasPersonalKey ? "إعدادات موديلي الشخصي المحفوظ ✓" : "حفظ موديل و API Key خاص بي (مشفّر)"}
          </button>
        )}
      </div>

      {quotaNotice && <p className="notice" role="status">{quotaNotice}</p>}
      {configNotice && <p className="notice" role="status">{configNotice}</p>}
      {askError && <p className="error" role="alert">{askError}</p>}

      {showQuotaRequest && (
        <form className="form" onSubmit={submitQuotaRequest} style={{ marginBottom: "1rem", padding: "0.75rem", border: "1px solid var(--line)", borderRadius: "10px" }}>
          <strong>طلب زيادة عدد الأسئلة اليومية من الأدمن</strong>
          <div className="two-col">
            <label>
              العدد اليومي المطلوب
              <select value={requestedQuota} onChange={(e) => setRequestedQuota(e.target.value)}>
                <option value="10">10 أسئلة / يوم</option>
                <option value="20">20 سؤال / يوم</option>
                <option value="50">50 سؤال / يوم</option>
                <option value="100">100 سؤال / يوم</option>
              </select>
            </label>
            <label>
              سبب أو ملاحظة (اختياري)
              <input value={quotaNote} onChange={(e) => setQuotaNote(e.target.value)} maxLength={400} placeholder="مثال: لدي تقارير تحاليل كثيرة للمتابعة" />
            </label>
          </div>
          <button disabled={requestingQuota}>{requestingQuota ? "جاري الإرسال…" : "إرسال الطلب للأدمن"}</button>
        </form>
      )}

      {canManageModels && showPersonalForm && (
        <form className="form" onSubmit={savePersonalModel} style={{ marginBottom: "1rem", padding: "0.75rem", border: "1px solid var(--line)", borderRadius: "10px" }}>
          <strong>موديلك الشخصي (يُحفظ ومفتاحه مشفّر في قاعدة البيانات لإيميلك)</strong>
          <div className="two-col">
            <label>
              المزوّد
              <select
                value={personalProvider}
                onChange={(e) => {
                  const p = e.target.value;
                  setPersonalProvider(p);
                  setPersonalModelId(personalModelDefaults[p] || "");
                }}
              >
                <option value="gemini">Google Gemini</option>
                <option value="openai">ChatGPT (OpenAI)</option>
                <option value="claude">Claude (Anthropic)</option>
              </select>
            </label>
            <label>
              Model ID
              <input value={personalModelId} onChange={(e) => setPersonalModelId(e.target.value)} dir="ltr" required maxLength={200} />
            </label>
          </div>
          <label>
            {savedConfig?.hasPersonalKey ? "تحديث API Key (اتركه فارغًا للإبقاء على المفتاح المحفوظ والمشفّر)" : "API Key الخاص بك (يُحفظ مشفّرًا في قاعدة البيانات)"}
            <input
              type="password"
              value={personalApiKey}
              onChange={(e) => setPersonalApiKey(e.target.value)}
              dir="ltr"
              required={!savedConfig?.hasPersonalKey}
              minLength={savedConfig?.hasPersonalKey ? 0 : 8}
              maxLength={500}
              placeholder="الصق الـ API Key هنا"
            />
          </label>
          <div className="actions">
            <button disabled={savingConfig}>{savingConfig ? "جاري الحفظ…" : "حفظ وتشفير في حسابي"}</button>
            {savedConfig?.hasPersonalKey && (
              <button type="button" className="ghost danger" disabled={savingConfig} onClick={clearPersonalModel}>
                حذف المفتاح الشخصي
              </button>
            )}
          </div>
        </form>
      )}

      <form className="form" onSubmit={async (event) => {
        event.preventDefault();
        if (!canAsk || !question.trim()) return;
        setAsking(true);
        setAskError(null);
        try {
          const res = await api("/me/ai-questions", {
            body: {
              question: question.trim(),
              ...(documentId ? { documentId } : {}),
              ...(canManageModels && !usingPersonalActive && aiModelId ? { aiModelId } : {}),
              usePersonalKey: canManageModels ? usingPersonalActive : false,
            },
          });
          setItems((prev) => [res.item, ...prev]);
          setQuota(res.quota);
          setQuestion("");
        } catch (err) {
          const limitText = quota?.dailyLimit != null ? ` (${number.format(quota.dailyLimit)} أسئلة يوميًا)` : "";
          setAskError(err?.status === 429 ? `وصلت للحد اليومي المسموح${limitText}. يمكنك طلب زيادة الحد من الأدمن.` : (err?.message || "تعذّر الحصول على إجابة."));
        } finally {
          setAsking(false);
        }
      }}>
        {canManageModels && savedConfig?.hasPersonalKey && (
          <label>وضع التشغيل
            <select
              value={usingPersonalActive ? "personal" : "platform"}
              onChange={(e) => {
                const nextPersonal = e.target.value === "personal";
                setUsePersonalKey(nextPersonal);
                api("/me/ai-config", { body: { usePersonalKey: nextPersonal } }).then(setSavedConfig).catch(() => {});
              }}
            >
              <option value="platform">الموديل الرئيسي للإدارة (مجاني · متبقي {number.format(remaining)} اليوم)</option>
              <option value="personal">موديلي الشخصي المحفوظ ({savedConfig.personalProvider} · {savedConfig.personalModelId})</option>
            </select>
          </label>
        )}
        {canManageModels && !usingPersonalActive && models.length > 0 && (
          <label>اختر الموديل الرئيسي
            <select
              value={aiModelId}
              onChange={(e) => {
                const nextId = e.target.value;
                setAiModelId(nextId);
                api("/me/ai-config", { body: { selectedModelId: nextId } }).then(setSavedConfig).catch(() => {});
              }}
            >
              {models.map((m) => <option key={m.id} value={m.id}>{m.name} ({m.provider} · {m.modelId})</option>)}
            </select>
          </label>
        )}
        <label>اختر التقرير (اختياري)
          <select value={documentId} onChange={(e) => setDocumentId(e.target.value)}>
            <option value="">كل التقارير المرفوعة والسجل</option>
            {documents.map((d) => <option key={d.id} value={d.id}>{label[d.kind]} · {day(d.createdAt)}</option>)}
          </select>
        </label>
        <label>سؤالك عن التقرير
          <textarea rows={3} required minLength={2} maxLength={1000} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="مثال: اشرح لي نتائج التحليل ده بشكل مبسط" />
        </label>
        <button disabled={!canAsk}>
          {asking ? "جاري التحليل…" : `اسأل ${activeButtonName}`}
        </button>
      </form>
      {items.map((item) => (
        <div className="record" key={item.id}>
          <div>
            <strong>{item.question}</strong>
            <p style={{ whiteSpace: "pre-wrap" }}>{item.answer}</p>
            <small>{canManageModels ? `${item.model} · ` : ""}{day(item.createdAt)}</small>
          </div>
        </div>
      ))}
    </section>
  );
}

function isExternalProvider(value) {
  return value === "openai" || value === "claude" || value === "gemini";
}

function resolveDefaultProvider(providers, serverDefault) {
  if (!Array.isArray(providers) || !providers.length) return "manual";
  if (serverDefault && serverDefault !== "manual" && providers.includes(serverDefault)) {
    return serverDefault;
  }
  for (const candidate of ["gemini", "openai", "claude", "local"]) {
    if (providers.includes(candidate)) return candidate;
  }
  return "manual";
}

function ReprocessDocumentPanel({
  doc,
  available: initialAvailable,
  defaultProvider: initialDefault,
  run,
  saving,
  onClose,
  onOpenReview,
  onRequestHumanReview,
}) {
  const [available, setAvailable] = useState(initialAvailable ?? []);
  const [defaultProvider, setDefaultProvider] = useState(initialDefault || "manual");
  const currentMethod = doc.requestedProvider || "manual";
  const suggestedProvider =
    currentMethod !== "manual"
      ? "manual"
      : defaultProvider !== "manual"
        ? defaultProvider
        : "manual";
  const [provider, setProvider] = useState(suggestedProvider);
  const [consent, setConsent] = useState(false);
  const [loadingOptions, setLoadingOptions] = useState(!(initialAvailable?.length));

  useEffect(() => {
    if (initialAvailable?.length) {
      setAvailable(initialAvailable);
      const nextDefault = resolveDefaultProvider(initialAvailable, initialDefault);
      setDefaultProvider(nextDefault);
      const nextChoice =
        currentMethod !== "manual"
          ? "manual"
          : nextDefault !== "manual"
            ? nextDefault
            : "manual";
      setProvider(nextChoice);
      setConsent(false);
      setLoadingOptions(false);
      return;
    }
    let active = true;
    api("/me/documents/processing-options")
      .then(({ providers, defaultProvider: serverDefault }) => {
        if (!active || !Array.isArray(providers)) return;
        const list = Object.keys(processingNames).filter((choice) => providers.includes(choice));
        const nextDefault = resolveDefaultProvider(list, serverDefault);
        const nextChoice =
          currentMethod !== "manual"
            ? "manual"
            : nextDefault !== "manual"
              ? nextDefault
              : "manual";
        setAvailable(list);
        setDefaultProvider(nextDefault);
        setProvider(nextChoice);
        setConsent(false);
      })
      .finally(() => {
        if (active) setLoadingOptions(false);
      });
    return () => { active = false; };
  }, [doc.id, currentMethod, initialAvailable, initialDefault]);

  const external = isExternalProvider(provider);
  const canSubmit = !loadingOptions && available.includes(provider) && (!external || consent);

  return (
    <section className="panel" style={{ marginBottom: "1rem" }}>
      <header className="section-head">
        <div>
          <h2>تغيير طريقة مراجعة {label[doc.kind]}</h2>
          <small className="muted">
            الطريقة الحالية: {processingNames[currentMethod] || currentMethod}
          </small>
        </div>
        <button type="button" className="ghost" onClick={onClose}>
          إغلاق
        </button>
      </header>
      <form
        className="form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!canSubmit) return;
          run(async () => {
            const updated = await api(`/me/documents/${doc.id}/reprocess`, {
              body: { provider, ...(external ? { consent: true } : {}) },
            });
            onClose();
            if (provider === "manual" && updated && onOpenReview) {
              onOpenReview(updated);
            }
          });
        }}
      >
        <label>
          اختر طريقة المراجعة الجديدة
          <select
            value={provider}
            disabled={loadingOptions || saving}
            onChange={(event) => {
              const next = event.target.value;
              setProvider(next);
              setConsent(false);
            }}
          >
            {Object.entries(processingNames).map(([choice, name]) => (
              <option key={choice} value={choice} disabled={!available.includes(choice)}>
                {name}
                {choice === defaultProvider && choice !== "manual" ? " (افتراضي AI)" : ""}
                {available.length > 0 && !available.includes(choice) ? " · غير مفعّل" : ""}
              </option>
            ))}
          </select>
        </label>
        {provider === "manual" && (
          <small>سيتم فتح المستند فورًا للإدخال والتعديل اليدوي دون إرساله للذكاء الاصطناعي.</small>
        )}
        {provider === "local" && (
          <small>تُعاد قراءة المستند على خادم البوابة المحلي دون إرساله لمزوّد خارجي.</small>
        )}
        {external && (
          <label className="check">
            <input
              type="checkbox"
              checked={consent}
              required
              onChange={(event) => setConsent(event.target.checked)}
            />
            أوافق على إعادة مراجعة المستند بواسطة {processingNames[provider]}.
          </label>
        )}
        <div className="actions">
          <button disabled={saving || !canSubmit}>
            {provider === "manual" ? "تحويل للمراجعة اليدوية" : "إعادة المراجعة بالذكاء الاصطناعي"}
          </button>
          <button
            type="button"
            className="secondary"
            disabled={saving}
            onClick={() => {
              onClose();
              onRequestHumanReview?.(doc);
            }}
          >
            أو طلب مراجعة الكول سنتر / الطبيب
          </button>
        </div>
      </form>
    </section>
  );
}

function DocumentUpload({ run, saving, onOptionsLoaded, canChooseModel = false, activated = true, dependentId = "" }) {
  const [available, setAvailable] = useState([]);
  const [defaultProvider, setDefaultProvider] = useState("manual");
  const [quota, setQuota] = useState(null);
  const [tierInfo, setTierInfo] = useState({ tier: null, aiEligible: true, unlimited: false });
  const [provider, setProvider] = useState("manual");
  const [showPicker, setShowPicker] = useState(false);
  const [userSelectedProvider, setUserSelectedProvider] = useState(false);
  const [consent, setConsent] = useState(false);
  const [optionsError, setOptionsError] = useState(null);
  const [optionsLoaded, setOptionsLoaded] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [selectedFileName, setSelectedFileName] = useState("");
  const external = canChooseModel ? isExternalProvider(provider) : provider === "ai";

  useEffect(() => {
    let active = true;
    setOptionsLoaded(false);
    api("/me/documents/processing-options")
      .then(({ providers, defaultProvider: serverDefault, quota: nextQuota, tier, aiEligible, unlimited }) => {
        if (!Array.isArray(providers)) {
          throw new Error("تعذّر تحميل طرق قراءة المستند.");
        }
        if (active) {
          setTierInfo({
            tier: tier ?? nextQuota?.tier ?? null,
            aiEligible: aiEligible ?? nextQuota?.aiEligible ?? true,
            unlimited: unlimited ?? nextQuota?.unlimited ?? false,
          });
          setQuota(nextQuota ?? null);
          if (!canChooseModel) {
            const hasAiProvider = providers.includes("ai") || providers.some((choice) => choice !== "manual");
            const canAi = Boolean(aiEligible ?? nextQuota?.aiEligible) && hasAiProvider;
            setAvailable(canAi ? ["ai"] : []);
            setDefaultProvider(canAi ? "ai" : "manual");
            setProvider(canAi ? "ai" : "manual");
            setConsent(false);
            setOptionsLoaded(true);
            onOptionsLoaded?.({ available: canAi ? ["ai"] : [], defaultProvider: canAi ? "ai" : "manual" });
            return;
          }
          const list = Object.keys(processingNames).filter((choice) => providers.includes(choice));
          const resolvedDefault = resolveDefaultProvider(list, serverDefault);
          setAvailable(list);
          setDefaultProvider(resolvedDefault);
          setOptionsLoaded(true);
          onOptionsLoaded?.({ available: list, defaultProvider: resolvedDefault });
          if (!userSelectedProvider) {
            setProvider(resolvedDefault);
            setConsent(false);
          }
        }
      })
      .catch((error) => {
        if (active) {
          setOptionsError(error);
          setOptionsLoaded(true);
        }
      });
    return () => { active = false; };
  }, [attempt, canChooseModel]);

  const goldLimitReached = !canChooseModel && tierInfo.aiEligible && !tierInfo.unlimited && quota && quota.remainingToday <= 0;
  const isNormalBlocked = !canChooseModel && !tierInfo.aiEligible;
  const aiUnavailable = optionsLoaded && !optionsError && activated && !isNormalBlocked && !goldLimitReached && !available.includes(provider);
  const hasFile = Boolean(selectedFileName);
  const canUpload = activated && !isNormalBlocked && !goldLimitReached && available.includes(provider) && (!external || consent) && hasFile;
  return (
    <section className="panel">
      <h2>رفع مستند للتحليل بالذكاء الاصطناعي</h2>
      {!activated && (
        <p className="notice" role="status">
          حسابك بانتظار التفعيل. لا يمكن رفع المستندات أو تعديل السجل الطبي قبل تفعيل الحساب.
        </p>
      )}
      {isNormalBlocked && (
        <p className="notice" role="status">
          حسابك حالياً على العضوية الأساسية (Normal). تحليل التقارير بالذكاء الاصطناعي متاح لعضويات Gold (أعضاء الشركات بحد 10 ملفات يومياً) و Diamond (تحليل غير محدود). تواصل مع شركتك أو الإدارة للترقية.
        </p>
      )}
      {aiUnavailable && (
        <p className="notice" role="status">
          خدمة تحليل المستندات بالذكاء الاصطناعي غير متاحة حالياً. يرجى المحاولة لاحقاً.
        </p>
      )}
      {!canChooseModel && tierInfo.aiEligible && tierInfo.unlimited && (
        <small>عضوية Diamond · تحليل غير محدود بالذكاء الاصطناعي</small>
      )}
      {!canChooseModel && tierInfo.aiEligible && !tierInfo.unlimited && quota && (
        goldLimitReached ? (
          <p className="notice" role="status">
            عضوية Gold · وصلت للحد اليومي ({number.format(quota.dailyLimit)} ملفات يومياً بتوقيت القاهرة). يتجدد رصيدك غداً، والملفات التي تفشل لا تستهلك من حصتك.
          </p>
        ) : (
          <small>عضوية Gold · المتبقي اليوم: {number.format(quota.remainingToday)} من {number.format(quota.dailyLimit)} ملفات (بتوقيت القاهرة)</small>
        )
      )}
      {canChooseModel && quota && !quota.unlimited && (
        <small>المتبقي اليوم: {number.format(quota.remainingToday)} من {number.format(quota.dailyLimit)} ملفات</small>
      )}
      <form className="form" noValidate onSubmit={(event) => {
        event.preventDefault();
        if (!hasFile || !canUpload) return;
        const form = event.currentTarget;
        const values = new FormData(form);
        const file = values.get("image");
        const query = new URLSearchParams({ kind: values.get("kind") });
        if (canChooseModel) query.set("provider", provider);
        if (dependentId) query.set("dependentId", dependentId);
        if (external) query.set("consent", "1");
        run(async () => {
          try {
            await api(`/me/documents?${query}`, { body: file, type: file.type });
          } catch (error) {
            if (error.status === 403) {
              throw new Error(error.message || "تحليل التقارير بالذكاء الاصطناعي متاح لعضويات Gold و Diamond فقط.");
            }
            if (error.status === 409) {
              throw new Error("الصورة دي مرفوعة بالفعل.");
            }
            if (error.status === 429) {
              throw new Error(error.message || "وصلت للحد اليومي المسموح لرفع المستندات (10 ملفات يومياً لعضوية Gold).");
            }
            throw error;
          }
          setAttempt((n) => n + 1);
          form.reset();
          setSelectedFileName("");
          setProvider(defaultProvider);
          setConsent(false);
          setUserSelectedProvider(false);
          setShowPicker(false);
        });
      }}>
        <label>
          نوع المستند
          <select name="kind">
            <option value="PRESCRIPTION">روشتة</option>
            <option value="LAB_REPORT">تحليل</option>
          </select>
        </label>
        {canChooseModel && (
          <div
            style={{
              padding: "0.7rem 0.85rem",
              borderRadius: "10px",
              background: "var(--surface-soft, #f0f5fc)",
              border: "1px solid var(--line)",
              display: "grid",
              gap: "0.4rem",
            }}
          >
            <div className="section-head" style={{ margin: 0 }}>
              <div>
                <strong>
                  {provider === "manual"
                    ? "طريقة المراجعة: مراجعة يدوية"
                    : `المراجعة الافتراضية: الذكاء الاصطناعي (${processingNames[provider]})`}
                </strong>
                <div>
                  <small className="muted">
                    {provider === "manual"
                      ? "ستقوم بإدخال ومراجعة بيانات الروشتة يدويًا بعد الرفع."
                      : "تُراجع الروشتة تلقائيًا بالذكاء الاصطناعي، ويمكنك التغيير للمراجعة اليدوية أو الكول سنتر في أي وقت."}
                  </small>
                </div>
              </div>
              <button
                type="button"
                className="secondary"
                disabled={!available.length || saving}
                onClick={() => setShowPicker((open) => !open)}
              >
                {showPicker ? "إخفاء الخيارات" : "تغيير طريقة المراجعة"}
              </button>
            </div>
            {showPicker && (
              <label style={{ marginTop: "0.3rem" }}>
                اختر طريقة قراءة المستند
                <select
                  value={provider}
                  disabled={!available.length || saving}
                  onChange={(event) => {
                    const next = event.target.value;
                    setProvider(next);
                    setUserSelectedProvider(true);
                    setConsent(false);
                  }}
                >
                  {Object.entries(processingNames).map(([choice, name]) => (
                    <option key={choice} value={choice} disabled={!available.includes(choice)}>
                      {name}
                      {choice === defaultProvider && choice !== "manual" ? " (افتراضي AI)" : ""}
                      {available.length > 0 && !available.includes(choice) ? " · غير مفعّل" : ""}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}
        {canChooseModel && provider === "local" && <small>الصورة تُقرأ على خادم البوابة من غير إرسالها لمزوّد خارجي.</small>}
        {external && (
          <label className="check">
            <input type="checkbox" checked={consent} required onChange={(event) => setConsent(event.target.checked)} />
            {canChooseModel
              ? `أوافق على إرسال المستند للمعالجة الخارجية بواسطة ${processingNames[provider]} (ويمكنني التغيير في أي وقت).`
              : "أوافق على إرسال المستند للمعالجة الخارجية التلقائية لاستخراج البيانات."}
          </label>
        )}
        {external && !consent && (
          <small role="status">يرجى الموافقة على المعالجة الخارجية التلقائية للمستند لتفعيل زر الرفع.</small>
        )}
        {optionsError && (
          <>
            <ErrorText error={optionsError} />
            <button type="button" className="secondary" onClick={() => {
              setOptionsError(null);
              setAttempt((value) => value + 1);
            }}>أعد تحميل طرق القراءة</button>
          </>
        )}
        <div className="mt-field">
          <label>صورة أو ملف PDF للورقة</label>
          <div className="mt-dropzone">
            <input
              name="image"
              required
              type="file"
              accept="image/jpeg,image/png,application/pdf"
              aria-label="اختر صورة أو ملف PDF"
              onChange={(e) => setSelectedFileName(e.target.files?.[0]?.name || "")}
            />
            <span className="mt-dropzone-btn">اختر ملفًا أو اسحبه هنا</span>
            <span className="mt-dropzone-file">
              {selectedFileName || "لم يتم اختيار ملف بعد"}
            </span>
            <small className="muted">JPG أو PNG أو PDF · حتى 10 ميجابايت</small>
          </div>
        </div>
        {activated && !isNormalBlocked && !goldLimitReached && available.includes(provider) && !hasFile && (
          <small role="status">يرجى اختيار ملف أولاً لتفعيل زر رفع المستند.</small>
        )}
        <button disabled={saving || !canUpload}>رفع المستند</button>
      </form>
    </section>
  );
}

function resolveDefaultWorkspace(account) {
  if (!account) return "individual";
  if (account.platformRole === "OPERATOR") return "operations";
  if (account.callCenterMemberships?.some((m) => m.role === "CALL_CENTER")) return "callcenter";
  if (account.callCenterMemberships?.some((m) => m.role === "ADMIN")) return "company";
  if (account.doctorMemberships?.length > 0) return "doctor";
  return "individual";
}

function Portal() {
  const deepLink = resolveDeepLink(location.pathname, location.search);
  const explicitMode = deepLink.workspace;
  const [mode, setMode] = useState(explicitMode ?? "individual");
  const [page, setPage] = useState(deepLink.page || "overview");
  const [careProviderId, setCareProviderId] = useState(null);
  const [careSpecialtyId, setCareSpecialtyId] = useState(null);
  const [careDoctorContext, setCareDoctorContext] = useState(null);
  const [careBookingDoctor, setCareBookingDoctor] = useState(null);
  const [careBookingDraft, setCareBookingDraft] = useState(null);
  const [careDependentId, setCareDependentId] = useState("");
  const [careDependents, setCareDependents] = useState([]);
  const [careDocProviderId, setCareDocProviderId] = useState("");
  const [careProvidersList, setCareProvidersList] = useState([]);
  const [user, setUser] = useState(undefined);
  const [entries, setEntries] = useState([]);
  const [next, setNext] = useState(null);
  const [filtered, setFiltered] = useState(null);
  const filterForm = useRef(null);
  const [searchFocus, setSearchFocus] = useState(false);
  const [criteria, setCriteria] = useState(null);
  const [editingEntry, setEditingEntry] = useState(null);
  const [docFilter, setDocFilter] = useState("all");
  const [stats, setStats] = useState({});
  const [activity, setActivity] = useState([]);
  const [tasks, setTasks] = useState({ open: [], completed: [] });
  const [documents, setDocuments] = useState([]);
  const [sharedDocs, setSharedDocs] = useState({ received: [], sent: [] });
  const [sharingDoc, setSharingDoc] = useState(null);
  const [reprocessingDoc, setReprocessingDoc] = useState(null);
  const [docProcessingMeta, setDocProcessingMeta] = useState({ available: [], defaultProvider: "manual" });
  const [reviewDocId, setReviewDocId] = useState("");
  const [reminderMed, setReminderMed] = useState(null);
  const [showPrintReport, setShowPrintReport] = useState(false);
  const [showHealthQr, setShowHealthQr] = useState(false);
  const [card, setCard] = useState(null);
  const [companies, setCompanies] = useState([]);
  const [requests, setRequests] = useState([]);
  const [queue, setQueue] = useState([]);
  const [review, setReview] = useState(null);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState(null);
  const filterPath = (filter, cursor) =>
    `/me/medical-entries?${new URLSearchParams({ ...filter, ...(cursor ? { after: cursor } : {}) })}`;
  const navigate = (target, options = {}) => {
    setPage(target);
    setReview(null);
    setEditingEntry(null);
    setNote("");
    if (options.clearDirectoryFilters) {
      setCareProviderId(null);
      setCareSpecialtyId(null);
    }
    if (target !== "booking-flow") {
      setCareBookingDoctor(null);
      if (!options.preserveBookingDraft) setCareBookingDraft(null);
    }
    if (typeof window !== "undefined") window.scrollTo?.({ top: 0, behavior: "auto" });
  };
  const startSearch = () => {
    navigate("timeline");
    setSearchFocus(true);
  };
  useEffect(() => {
    if (mode !== "individual" || !user) return;
    const shortcut = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        startSearch();
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [mode, user]);
  useEffect(() => {
    if (searchFocus && page === "timeline") {
      filterForm.current?.elements.namedItem("q")?.focus();
      setSearchFocus(false);
    }
  }, [searchFocus, page]);
  async function refresh(activeMode = mode) {
    if (activeMode === "company") {
      try {
        const [workspace, all] = await Promise.all([
          api("/company-workspace"),
          api("/company-requests"),
        ]);
        setCompanies(workspace);
        setRequests(all);
      } catch (err) {
        if (err?.status === 403) {
          setCompanies([]);
          setError(err);
          return;
        }
        throw err;
      }
    } else if (activeMode === "operations") {
      try {
        setQueue(await api("/operations/company-requests"));
      } catch (err) {
        if (err?.status === 403) {
          setQueue([]);
          setError(new Error("صلاحية الأدمن غير مفعّلة أو تحتاج التحقق بخطوتين (MFA)."));
          return;
        }
        throw err;
      }
    } else if (activeMode === "doctor" || activeMode === "callcenter") {
      return;
    } else {
      const [timeline, docs, emergency, overview, reminders, events, shared] =
        await Promise.all([
          api("/me/medical-entries"),
          api("/me/documents"),
          api("/me/emergency"),
          api("/me/overview"),
          api("/me/tasks"),
          api("/me/activity"),
          api("/me/shared-documents").catch(() => ({ received: [], sent: [] })),
        ]);
      setEntries(timeline.items);
      setNext(timeline.next);
      setDocuments(docs);
      setSharedDocs(shared);
      setCard(emergency);
      setStats(overview);
      setTasks(reminders);
      setActivity(events);
      if (criteria) setFiltered(await api(filterPath(criteria)));
    }
  }
  const [needsCompanyCode, setNeedsCompanyCode] = useState(false);
  const [needsGmail, setNeedsGmail] = useState(false);
  const [activationCode, setActivationCode] = useState("");
  const [guestJoinCode, setGuestJoinCode] = useState("");
  const [guestRequestText, setGuestRequestText] = useState("");
  const [activating, setActivating] = useState(false);
  function loadAccount() {
    setError(null);
    return api("/me")
      .catch(async (e) => {
        if (e.status !== 403) throw e;
        let storedCode = "";
        try { storedCode = sessionStorage.getItem("meditrust_company_code") || ""; } catch {}
        await api("/individuals/register", { body: storedCode ? { companyCode: storedCode } : {} });
        try { sessionStorage.removeItem("meditrust_company_code"); } catch {}
        return api("/me");
      })
      .then((account) => {
        const resolvedMode = explicitMode ?? resolveDefaultWorkspace(account);
        setNeedsCompanyCode(false);
        setNeedsGmail(false);
        setMode(resolvedMode);
        setUser(account);
        return refresh(resolvedMode);
      })
      .catch((e) => {
        if (e.status === 401) setUser(null);
        else if (e.status === 403 && e.code === "GMAIL_REQUIRED") {
          setNeedsGmail(true);
          setUser(null);
        } else if (e.status === 403 && (e.code === "COMPANY_CODE_REQUIRED" || e.code === "INVALID_COMPANY_CODE")) {
          try { sessionStorage.removeItem("meditrust_company_code"); } catch {}
          setNeedsCompanyCode(true);
          setUser(null);
          setError(e.code === "INVALID_COMPANY_CODE" ? new Error("كود الشركة غير صحيح أو منتهي الصلاحية.") : null);
        } else {
          setUser((prev) => prev ?? null);
          setError(e);
        }
      });
  }
  useEffect(() => {
    loadAccount();
  }, []);
  const refreshCareDependents = () => {
    const care = createCareApi(api);
    return care.dependents()
      .then((res) => setCareDependents(Array.isArray(res) ? res : (res?.items || [])))
      .catch(() => {});
  };
  useEffect(() => {
    if (!user || mode !== "individual") return;
    refreshCareDependents();
    const care = createCareApi(api);
    care.providers({ limit: 50 })
      .then((res) => setCareProvidersList(Array.isArray(res?.items) ? res.items : []))
      .catch(() => {});
  }, [user, mode]);
  const effectiveDependentId = careDependentId && careDependentId !== "self" ? careDependentId : "";
  useEffect(() => {
    if (!user || mode !== "individual" || page !== "documents") return;
    if (!careDocProviderId && !effectiveDependentId) {
      api("/me/documents")
        .then((docs) => { if (Array.isArray(docs)) setDocuments(docs); })
        .catch(() => {});
      return;
    }
    const care = createCareApi(api);
    care.documentsFiltered({ providerId: careDocProviderId, dependentId: effectiveDependentId })
      .then((docs) => { if (Array.isArray(docs)) setDocuments(docs); })
      .catch(() => {});
  }, [careDocProviderId, effectiveDependentId, careDependentId, page, user, mode]);
  const pending = documents.some(
    (doc) => doc.status === "QUEUED" || doc.status === "PROCESSING",
  );
  useEffect(() => {
    if (!pending) return;
    const care = createCareApi(api);
    const timer = setInterval(
      () =>
        Promise.all([
          (careDocProviderId || effectiveDependentId)
            ? care.documentsFiltered({ providerId: careDocProviderId, dependentId: effectiveDependentId })
            : api("/me/documents"),
          api("/me/overview"),
        ])
          .then(([docs, summary]) => {
            if (Array.isArray(docs)) setDocuments(docs);
            setStats(summary);
          })
          .catch(() => clearInterval(timer)),
      2500,
    );
    return () => clearInterval(timer);
  }, [pending, careDocProviderId, effectiveDependentId]);
  async function run(action) {
    if (saving) return;
    setSaving(true);
    setNote("");
    setError(null);
    try {
      await action();
      await refresh();
      setNote("تم الحفظ.");
    } catch (e) {
      setError(e);
    } finally {
      setSaving(false);
    }
  }
  async function downloadHistory() {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const data = await api("/me/medical-entries/export", { body: {} });
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "medical-history.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNote("تم تنزيل نسخة من السجل الصحي.");
    } catch (issue) {
      if (issue.status === 403) {
        location.assign("/v1/auth/login?mode=individual&stepup=1&page=timeline");
        return;
      }
      setError(issue);
    } finally {
      setSaving(false);
    }
  }
  if (user === undefined)
    return (
      <main className="emergency-page">
        <Brand />
        <Empty>جاري تحميل الحساب…</Empty>
      </main>
    );
  if (needsGmail)
    return (
      <main className="emergency-page">
        <Brand />
        <section className="panel">
          <h1>مطلوب حساب Google (Gmail)</h1>
          <p className="muted">
            التسجيل في بوابة mediTrust يتطلب بريدًا إلكترونيًا مرتبطًا بـ Google (<code>@gmail.com</code>) لسهولة التفعيل واستعادة كلمة المرور عبر Google.
          </p>
          <div className="actions">
            <button
              type="button"
              onClick={() => api("/auth/logout", { body: {} }).then(() => location.assign("/login")).catch(setError)}
            >
              تسجيل الخروج والدخول بحساب Gmail
            </button>
          </div>
        </section>
      </main>
    );
  if (needsCompanyCode)
    return (
      <main className="emergency-page">
        <Brand />
        <section className="panel">
          <h1>تفعيل الحساب بكود الشركة</h1>
          <p className="muted">لأمان المنصة، لا يمكن إنشاء أو تفعيل حساب جديد بدون كود من شركتك.</p>
          <ErrorText error={error} />
          <form
            className="form"
            onSubmit={async (event) => {
              event.preventDefault();
              if (activating || activationCode.trim().length < 4) return;
              setActivating(true);
              setError(null);
              try {
                await api("/individuals/register", { body: { companyCode: activationCode.trim() } });
                const account = await api("/me");
                setNeedsCompanyCode(false);
                setUser(account);
                await refresh();
              } catch (err) {
                setError(new Error(err?.code === "INVALID_COMPANY_CODE" ? "كود الشركة غير صحيح أو منتهي الصلاحية." : (err?.message || "تعذّر تفعيل الحساب.")));
              } finally {
                setActivating(false);
              }
            }}
          >
            <label>
              كود الشركة أو كود الدعوة
              <input
                value={activationCode}
                onChange={(e) => setActivationCode(e.target.value)}
                dir="ltr"
                required
                minLength={4}
                maxLength={80}
                placeholder="مثال: MT-XXXX-XXXX"
                autoComplete="off"
              />
            </label>
            <div className="actions">
              <button disabled={activating}>{activating ? "جاري التفعيل…" : "تفعيل الحساب"}</button>
              <button
                type="button"
                className="ghost"
                onClick={() => api("/auth/logout", { body: {} }).then(() => location.assign("/login")).catch(setError)}
              >
                تسجيل الخروج
              </button>
            </div>
          </form>
        </section>
      </main>
    );
  if (!user) return <SignIn error={error} deepLink={deepLink} onSignedIn={() => { setUser(undefined); loadAccount(); }} />;
  const canManageModels = user.platformRole === "OPERATOR" && mode === "operations";
  const displayed = filtered?.items ?? entries;
  const timelineCursor = filtered ? filtered.next : next;
  const visibleDocuments = documents.filter(
    (doc) =>
      docFilter === "all" ||
      (docFilter === "pending"
        ? ["QUEUED", "PROCESSING"].includes(doc.status)
        : doc.status === docFilter),
  );
  return (
    <WorkspaceShell
      mode={mode}
      page={page}
      navigate={navigate}
      user={user}
      alerts={stats.documents?.REVIEW ?? 0}
      topRight={<NotificationsBell api={api} onNavigate={navigate} onTaskChanged={refresh} />}
      onUpload={() => navigate("documents")}
      onSearch={startSearch}
      onLogout={() =>
        api("/auth/logout", { body: {} })
          .then(() => location.assign("/"))
          .catch(setError)
      }
    >
      <ErrorText
        error={error}
        mfaUrl={
          error?.status === 403
            ? `/v1/auth/login?mode=${mode}&stepup=1&page=${page}`
            : null
        }
      />
      <p className="notice" role="status">
        {saving ? "جاري الحفظ…" : note}
      </p>
      {mode === "individual" && user.isGuest && (
        <section
          className="panel"
          style={{
            marginBottom: "1rem",
            background: "#edf3fc",
            border: "1px solid #163569",
          }}
        >
          <div className="section-head" style={{ marginBottom: "0.4rem" }}>
            <h2 style={{ margin: 0, color: "#163569" }}>
              حساب ضيف (Gmail) · بانتظار التفعيل من الأدمن
            </h2>
            <span className="badge active">ضيف</span>
          </div>
          <p style={{ marginTop: 0 }}>
            تم تسجيل دخولك بنجاح كضيف عبر <bdi dir="ltr">{user.email}</bdi>. سيقوم الأدمن بتفعيل حسابك وربطك بشركتك وسيصلك إشعار ورسالة على Gmail فور التفعيل.
          </p>
          <div className="two-col" style={{ gap: "0.75rem" }}>
            <form
              className="filter-form"
              onSubmit={(event) => {
                event.preventDefault();
                if (guestJoinCode.trim().length < 4) return;
                run(async () => {
                  await api("/me/join-company", { body: { companyCode: guestJoinCode.trim() } });
                  setGuestJoinCode("");
                  setUser(await api("/me"));
                });
              }}
            >
              <label style={{ flex: 1 }}>
                لديك كود شركة الآن؟ (تفعيل فوري)
                <input
                  value={guestJoinCode}
                  onChange={(e) => setGuestJoinCode(e.target.value)}
                  dir="ltr"
                  placeholder="MT-XXXX-XXXX"
                  maxLength={80}
                />
              </label>
              <button disabled={saving || guestJoinCode.trim().length < 4}>تفعيل بالكود</button>
            </form>
            <form
              className="filter-form"
              onSubmit={(event) => {
                event.preventDefault();
                const text = guestRequestText.trim() || "أرجو تفعيل حساب الضيف الخاص بي وربطي بشركتي.";
                run(async () => {
                  await api("/me/support", { body: { kind: "HELP", message: `طلب تفعيل حساب ضيف: ${text}` } });
                  setGuestRequestText("");
                  setNote("تم إرسال طلب التفعيل إلى الأدمن بنجاح.");
                });
              }}
            >
              <label style={{ flex: 1 }}>
                اكتب اسم شركتك لإرسال تذكير للأدمن
                <input
                  value={guestRequestText}
                  onChange={(e) => setGuestRequestText(e.target.value)}
                  placeholder="مثال: موظف في شركة …"
                  maxLength={300}
                />
              </label>
              <button className="secondary" disabled={saving}>إرسال طلب تفعيل</button>
            </form>
          </div>
        </section>
      )}
      {deepLink.invalidWorkspace ? (
        <section className="panel" role="alert">
          <h2>مساحة العمل غير مدعومة</h2>
          <p className="error">
            مساحة العمل المطلوبة (<bdi dir="ltr">{deepLink.invalidWorkspace}</bdi>) غير متاحة أو غير مدعومة. اختر إحدى المساحات المصرّح بها لحسابك.
          </p>
          <div className="actions">
            <a className="button" href="/?workspace=individual">مساحة الأفراد</a>
            <a className="button secondary" href="/?workspace=company">مساحة الشركة</a>
            {user.platformRole === "OPERATOR" && (
              <a className="button secondary" href="/?workspace=operations">لوحة الأدمن</a>
            )}
          </div>
        </section>
      ) : page === "account" ? (
        <AccountPage user={user} mode={mode} api={api} run={run} saving={saving} onName={(name) => setUser((previous) => ({ ...previous, name }))} />
      ) : page === "support" ? (
        <SupportPage api={api} run={run} saving={saving} companyEmail={user.membership?.company?.supportEmail} />
      ) : mode === "operations" && page === "platform-analytics" ? (
        <AdminAnalyticsPage api={api} />
      ) : mode === "operations" && page === "platform-call-center" ? (
        <CallCenterWorkspace api={api} run={run} saving={saving} />
      ) : mode === "operations" && page === "platform-accounts" ? (
        <PlatformAccounts api={api} run={run} saving={saving} currentUserId={user.id} />
      ) : mode === "operations" && page === "platform-models" ? (
        <PlatformModels api={api} run={run} saving={saving} />
      ) : mode === "operations" && page === "platform-support" ? (
        <SupportPage api={api} run={run} saving={saving} operator />
      ) : mode === "operations" && page === "platform-activity" ? (
        <PlatformActivity api={api} />
      ) : mode === "operations" ? (
        <PlatformCompanies
          api={api}
          run={run}
          saving={saving}
          queue={queue}
          InvitationCode={InvitationCode}
          onCompanyActivated={async () => setQueue(await api("/operations/company-requests"))}
        />
      ) : mode === "doctor" ? (
        <DoctorWorkspace api={api} run={run} saving={saving} />
      ) : mode === "callcenter" ? (
        <CallCenterWorkspace api={api} run={run} saving={saving} />
      ) : mode !== "individual" ? (
        <Company
          mode={mode}
          run={run}
          requests={requests}
          companies={companies}
          queue={queue}
          page={page}
          navigate={navigate}
          saving={saving}
        />
      ) : (
        <>
          {page === "overview" && (
            <CareHomePage
              api={api}
              navigate={navigate}
              dependents={careDependents}
              selectedDependent={careDependentId}
              onSelectDependent={setCareDependentId}
              onOpenProvider={(id) => {
                setCareProviderId(id);
                navigate("provider-detail");
              }}
              onOpenSpecialty={(id) => {
                setCareSpecialtyId(id);
                setCareProviderId(null);
                navigate("doctors");
              }}
            />
          )}
          {page === "providers" && (
            <ProvidersPage
              api={api}
              onOpenProvider={(id) => {
                setCareProviderId(id);
                navigate("provider-detail");
              }}
            />
          )}
          {page === "provider-detail" && (
            <ProviderDetailPage
              api={api}
              providerId={careProviderId}
              onBack={() => navigate("providers")}
              onOpenDoctor={(id, docProviderId, docSpecialtyId) => {
                setCareDoctorContext({
                  doctorUserId: id,
                  providerId: docProviderId || careProviderId,
                  specialtyId: docSpecialtyId || null,
                });
                navigate("doctor-detail");
              }}
              onSeeDoctors={(id) => {
                setCareProviderId(id);
                setCareSpecialtyId(null);
                navigate("doctors");
              }}
            />
          )}
          {page === "specialties" && (
            <SpecialtiesPage
              api={api}
              onBrowseProviders={() => navigate("providers")}
              onOpenSpecialty={(id) => {
                setCareSpecialtyId(id);
                setCareProviderId(null);
                navigate("doctors");
              }}
            />
          )}
          {page === "doctors" && (
            <DoctorsPage
              api={api}
              specialtyId={careSpecialtyId}
              providerId={careProviderId}
              onClearFilter={() => {
                setCareSpecialtyId(null);
                setCareProviderId(null);
              }}
              onOpenDoctor={(id, docProviderId, docSpecialtyId) => {
                setCareDoctorContext({
                  doctorUserId: id,
                  providerId: docProviderId || careProviderId,
                  specialtyId: docSpecialtyId || careSpecialtyId,
                });
                navigate("doctor-detail");
              }}
            />
          )}
          {page === "doctor-detail" && (
            <DoctorProfilePage
              api={api}
              doctorUserId={careDoctorContext?.doctorUserId}
              providerId={careDoctorContext?.providerId}
              specialtyId={careDoctorContext?.specialtyId}
              onBack={() => navigate("doctors")}
              onBook={(doc) => {
                setCareBookingDoctor(doc);
                navigate("booking-flow");
              }}
            />
          )}
          {page === "booking-flow" && (
            <BookingFlowPage
              api={api}
              dependents={careDependents}
              activated={user.activatedAt !== null && !user.isGuest}
              initialDoctor={careBookingDoctor}
              initialDraft={careBookingDraft}
              onSeedConsumed={() => setCareBookingDoctor(null)}
              onDraftConsumed={() => setCareBookingDraft(null)}
              onManageDependents={(draft) => {
                setCareBookingDraft(draft);
                navigate("dependents", { preserveBookingDraft: true });
              }}
              onViewAppointments={() => navigate("appointments")}
            />
          )}
          {page === "appointments" && (
            <AppointmentsPage
              api={api}
              dependents={careDependents}
              selectedDependent={careDependentId}
              onSelectDependent={setCareDependentId}
              navigate={navigate}
            />
          )}
          {page === "activity" && (
            <>
              <SectionTitle
                title="سجل النشاط"
                detail="آخر العمليات على حسابك، بما فيها فتح ملخص الطوارئ."
              />
              <Activity items={activity} />
            </>
          )}
          {page === "tasks" && (
            <TaskCenter
              key={reminderMed?.name || "tasks"}
              tasks={tasks}
              initialMedication={reminderMed}
              create={(body, reset) =>
                run(async () => {
                  await api("/me/tasks", { body });
                  reset();
                })
              }
              createMedicationReminder={(body, reset) =>
                run(async () => {
                  await api("/me/medication-reminders", { body });
                  setReminderMed(null);
                  reset();
                })
              }
              change={(id, completed) =>
                run(() => api(`/me/tasks/${id}/state`, { body: { completed } }))
              }
            />
          )}
          {page === "timeline" && (
            <>
              <div className="actions" style={{ marginBottom: "0.75rem" }}>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setShowHealthQr((open) => !open)}
                >
                  تنزيل الملف الصحي (QR)
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setShowPrintReport(true)}
                >
                  طباعة / حفظ تقرير طبي PDF
                </button>
              </div>
              {showHealthQr && (
                <HealthFileQrPanel
                  card={card}
                  userName={user?.displayName}
                  saving={saving}
                  onDownloadJson={downloadHistory}
                  onGoEmergency={() => {
                    setShowHealthQr(false);
                    navigate("emergency");
                  }}
                  onClose={() => setShowHealthQr(false)}
                />
              )}
              <SectionTitle
                title="السجل الطبي"
                detail="ابحث في تاريخك أو اعرض نوعًا محددًا من البنود."
              />
              <div className="two-col">
                <section className="panel">
                  <h2>التاريخ المرضي</h2>
                  <form
                    ref={filterForm}
                    className="filter-form"
                    onSubmit={async (event) => {
                      event.preventDefault();
                      const values = new FormData(event.currentTarget);
                      const filter = Object.fromEntries(
                        [...values].filter(([, value]) => String(value).trim()),
                      );
                      try {
                        setFiltered(await api(filterPath(filter)));
                        setCriteria(filter);
                        setEditingEntry(null);
                      } catch (issue) {
                        setError(issue);
                      }
                    }}
                  >
                    <label>
                      بحث في العنوان
                      <input
                        name="q"
                        maxLength={120}
                        placeholder="اسم دواء أو حالة"
                        type="search"
                      />
                    </label>
                    <label>
                      نوع البند
                      <select name="kind">
                        <option value="">الكل</option>
                        {kinds.map((kind) => (
                          <option key={kind} value={kind}>
                            {label[kind]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      عرض البنود
                      <select name="archived">
                        <option value="">السجل الحالي</option>
                        <option value="1">الأرشيف</option>
                      </select>
                    </label>
                    <button>بحث</button>
                  </form>
                  {filtered && (
                    <button
                      className="ghost"
                      onClick={() => {
                        filterForm.current?.reset();
                        setFiltered(null);
                        setCriteria(null);
                        setEditingEntry(null);
                      }}
                    >
                      مسح الفلتر
                    </button>
                  )}
                  {!displayed.length && (
                    <Empty>
                      {filtered
                        ? "لا توجد نتائج مطابقة للبحث."
                        : "لم تُضف أي بنود إلى السجل الطبي بعد."}
                    </Empty>
                  )}
                  {displayed.map((entry) => (
                    <div className="record" key={entry.id}>
                      <div>
                        <small>
                          {label[entry.kind]} ·{" "}
                          {entry.documentId ? "من مستند راجعته" : "إدخال يدوي"}
                        </small>
                        <strong>{entry.title}</strong>
                        <small>
                          {Object.entries(entry.details ?? {})
                            .filter(([, value]) => value)
                            .map(([key, value]) => `${label[key]}: ${value}`)
                            .join(" · ")}
                        </small>
                      </div>
                      <div>
                        <time>{day(entry.occurredOn ?? entry.createdAt)}</time>
                        <div className="actions">
                          {entry.kind === "MEDICATION" && !entry.archivedAt && (
                            <button
                              type="button"
                              className="ghost"
                              disabled={saving}
                              onClick={() => {
                                setReminderMed({ name: entry.title, dose: entry.details?.dose || "" });
                                navigate("tasks");
                              }}
                            >
                              ⏰ تذكير
                            </button>
                          )}
                          {!entry.archivedAt && <button className="secondary" disabled={saving} onClick={() => setEditingEntry(entry)}>تعديل</button>}
                          <button className="ghost" disabled={saving} onClick={() => {
                            const archived = !entry.archivedAt;
                            if (archived && !window.confirm("هل تريد أرشفة هذا البند؟ إذا كان منشورًا في بطاقة الطوارئ، فسيتوقف الرابط الحالي.")) return;
                            run(async () => {
                              await api(`/me/medical-entries/${entry.id}/archive`, { body: { version: entry.version, archived } });
                              setEditingEntry(null);
                            });
                          }}>{entry.archivedAt ? "استعادة" : "أرشفة"}</button>
                        </div>
                      </div>
                    </div>
                  ))}
                  {timelineCursor && (
                    <button
                      className="secondary"
                      onClick={() =>
                        api(filterPath(criteria ?? {}, timelineCursor))
                          .then((result) => {
                            if (filtered)
                              setFiltered({
                                items: [...displayed, ...result.items],
                                next: result.next,
                              });
                            else {
                              setEntries([...entries, ...result.items]);
                              setNext(result.next);
                            }
                          })
                          .catch(setError)
                      }
                    >
                      عرض المزيد
                    </button>
                  )}
                </section>
                <section className="panel">
                  <h2>{editingEntry ? "تعديل البند" : "إضافة للسجل"}</h2>
                  {editingEntry && <>
                    <p>تعديل بند منشور في بطاقة الطوارئ بيوقف الرابط الحالي لحد ما تنشر الملخص من جديد.</p>
                    <button type="button" className="ghost" onClick={() => setEditingEntry(null)}>إلغاء التعديل</button>
                  </>}
                  {user.activatedAt === null && (
                    <p className="notice" role="status">
                      حسابك بانتظار التفعيل. لا يمكن رفع المستندات أو تعديل السجل الطبي قبل تفعيل الحساب.
                    </p>
                  )}
                  <EntryForm key={editingEntry?.id ?? "new"} initial={editingEntry ?? {}} onlyKind={editingEntry?.kind}
                    disabled={saving || user.activatedAt === null} caption={editingEntry ? "حفظ التعديل" : "حفظ في السجل"}
                    onSave={(row) => run(async () => {
                      if (editingEntry) {
                        await api(`/me/medical-entries/${editingEntry.id}/edit`, { body: { ...row, version: editingEntry.version } });
                        setEditingEntry(null);
                      } else await api("/me/medical-entries", { body: row });
                    })} />
                </section>
              </div>
            </>
          )}
          {page === "documents" &&
            (review ? (
              <Review
                key={review.id}
                doc={review}
                run={run}
                onClose={() => setReview(null)}
                onChangeMethod={
                  canManageModels
                    ? (docItem) => {
                        setReview(null);
                        setReprocessingDoc(docItem);
                      }
                    : undefined
                }
                onRequestHumanReview={(docItem) => {
                  setReview(null);
                  setReviewDocId(docItem.id);
                  navigate("reviews");
                }}
              />
            ) : (
              <>
                <SectionTitle
                  title="مركز المستندات"
                  detail={
                    canManageModels
                      ? "تُراجع الروشتات والتحاليل تلقائيًا بالذكاء الاصطناعي، ويمكنك تغيير طريقة المراجعة ليدوي أو طلب مراجعة الكول سنتر / الطبيب في أي وقت."
                      : "ارفع الروشتات والتحاليل لتظهر لك النتيجة تلقائيًا، ويمكنك طلب مراجعة الكول سنتر أو الطبيب في أي وقت."
                  }
                />
                {reprocessingDoc && (
                  <ReprocessDocumentPanel
                    doc={reprocessingDoc}
                    available={docProcessingMeta.available}
                    defaultProvider={docProcessingMeta.defaultProvider}
                    run={run}
                    saving={saving}
                    onClose={() => setReprocessingDoc(null)}
                    onOpenReview={(updatedDoc) => setReview(updatedDoc)}
                    onRequestHumanReview={(docItem) => {
                      setReviewDocId(docItem.id);
                      navigate("reviews");
                    }}
                  />
                )}
                {sharingDoc && (
                  <ShareDocumentPanel
                    api={api}
                    doc={sharingDoc}
                    onClose={() => setSharingDoc(null)}
                    onSent={async () => {
                      setNote("تم إرسال المستند بنجاح.");
                      setSharedDocs(await api("/me/shared-documents").catch(() => ({ received: [], sent: [] })));
                    }}
                  />
                )}
                <div className="two-col">
                  <section className="panel">
                    <h2>مستنداتي</h2>
                    <div className="mt-docs-filter">
                      <MtDependentSwitcher
                        dependents={careDependents}
                        value={careDependentId}
                        onChange={(val) => {
                          setCareDependentId(val);
                          if (!val && !careDocProviderId) api("/me/documents").then(setDocuments).catch(() => {});
                        }}
                        onManage={() => navigate("dependents")}
                      />
                      <MtFormField id="mt-doc-provider" label={CARE_COPY.documentsProviderFilter}>
                        <select
                          id="mt-doc-provider"
                          className="mt-select"
                          value={careDocProviderId}
                          onChange={(e) => {
                            const val = e.target.value;
                            setCareDocProviderId(val);
                            if (!val && !careDependentId) api("/me/documents").then(setDocuments).catch(() => {});
                          }}
                        >
                          <option value="">{CARE_COPY.documentsProviderAll}</option>
                          {careProvidersList.map((p) => (
                            <option key={p.id} value={p.id}>{p.name}</option>
                          ))}
                        </select>
                      </MtFormField>
                    </div>
                    <div className="segmented" aria-label="حالة المستند">
                      {[
                        ["all", "الكل"],
                        ["REVIEW", "تحتاج مراجعة"],
                        ["pending", "قيد القراءة"],
                        ["APPROVED", "معتمدة"],
                        ["FAILED", "لم تُقرأ"],
                      ].map(([id, name]) => (
                        <button
                          key={id}
                          type="button"
                          className={docFilter === id ? "is-active" : ""}
                          onClick={() => setDocFilter(id)}
                        >
                          {name}
                        </button>
                      ))}
                    </div>
                    {!visibleDocuments.length && (
                      <Empty>
                        {documents.length
                          ? "لا توجد مستندات في هذه الحالة."
                          : "ستظهر الروشتات والتحاليل المرفوعة هنا."}
                      </Empty>
                    )}
                    {visibleDocuments.map((doc) => (
                      <div className="record" key={doc.id}>
                        <div>
                          <strong>{label[doc.kind]}</strong>
                          {doc.dependentId && (() => {
                            const dep = careDependents.find((d) => d.id === doc.dependentId);
                            return dep?.fullName ? <span className="badge" style={{ marginInlineStart: "0.4rem" }}>{dep.fullName}</span> : null;
                          })()}
                          <small>
                            {day(doc.createdAt)}
                            {canManageModels && (
                              doc.provider && !Object.hasOwn(processingNames, doc.provider) && !doc.provider.includes(":")
                                ? ` · ${doc.provider}`
                                : Object.hasOwn(processingNames, doc.requestedProvider)
                                  ? ` · ${processingNames[doc.requestedProvider]}`
                                  : ""
                            )}
                          </small>
                        </div>
                        <div className="actions">
                          <span
                            className={`badge ${doc.status === "REVIEW" || doc.status === "NEEDS_TYPE_CONFIRMATION" ? "active" : ""}`}
                          >
                            {doc.status === "QUEUED" || doc.status === "PROCESSING"
                              ? "جاري التحليل..."
                              : doc.status === "REVIEW"
                                ? "نجحت النتيجة · جاهز للمراجعة"
                                : doc.status === "NEEDS_TYPE_CONFIRMATION"
                                  ? "نجحت النتيجة · تأكيد النوع"
                                  : doc.status === "FAILED"
                                    ? "فشل التحليل · قابل لإعادة المحاولة"
                                    : label[doc.status]}
                          </span>
                          {(doc.status === "REVIEW" || doc.status === "NEEDS_TYPE_CONFIRMATION" || doc.status === "NEEDS_INFO" || doc.status === "FAILED") && (
                            <button
                              className="secondary"
                              onClick={() => setReview(doc)}
                            >
                              {doc.status === "FAILED"
                                ? "إدخال يدوي"
                                : doc.status === "NEEDS_TYPE_CONFIRMATION"
                                  ? "عرض وتأكيد النتيجة"
                                  : "عرض النتيجة والمراجعة"}
                            </button>
                          )}
                          {doc.status === "FAILED" && (
                            <button
                              type="button"
                              className="secondary"
                              disabled={saving}
                              onClick={() => run(async () => {
                                await api(`/me/documents/${doc.id}/reprocess`, { body: { consent: true } });
                              })}
                            >
                              إعادة التحليل
                            </button>
                          )}
                          {canManageModels && doc.status !== "APPROVED" && doc.status !== "PROCESSING" && (
                            <button
                              type="button"
                              className="ghost"
                              disabled={saving}
                              onClick={() => setReprocessingDoc(doc)}
                            >
                              تغيير المراجعة
                            </button>
                          )}
                          <a
                            className="quiet"
                            href={`/v1/me/documents/${doc.id}/image`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {doc.mimeType === "application/pdf" ? "ملف PDF" : "الصورة"}
                          </a>
                          <details className="doc-more-menu">
                            <summary>المزيد ▾</summary>
                            <div className="doc-more-popover">
                              <button
                                type="button"
                                className="ghost"
                                disabled={saving}
                                onClick={() => {
                                  setReviewDocId(doc.id);
                                  navigate("reviews");
                                }}
                              >
                                مراجعة كول سنتر
                              </button>
                              <button
                                type="button"
                                className="ghost"
                                disabled={saving}
                                onClick={() => setSharingDoc(doc)}
                              >
                                إرسال
                              </button>
                              <button
                                type="button"
                                className="ghost danger"
                                disabled={saving}
                                onClick={() => {
                                  if (!window.confirm("حذف هذا المستند نهائيًا؟")) return;
                                  run(async () => {
                                    await api(`/me/documents/${doc.id}/delete`, { body: {} });
                                    if (sharingDoc?.id === doc.id) setSharingDoc(null);
                                    if (reprocessingDoc?.id === doc.id) setReprocessingDoc(null);
                                  });
                                }}
                              >
                                حذف
                              </button>
                            </div>
                          </details>
                        </div>
                      </div>
                    ))}
                  </section>
                  <DocumentUpload
                    run={run}
                    saving={saving}
                    canChooseModel={canManageModels}
                    activated={user.activatedAt !== null}
                    dependentId={effectiveDependentId}
                    onOptionsLoaded={setDocProcessingMeta}
                  />
                  <SharedDocumentsPanel
                    api={api}
                    shared={sharedDocs}
                    run={run}
                    saving={saving}
                    onChanged={refresh}
                  />
                </div>
              </>
            ))}
          {page === "trends" && (
            <>
              <LabTrendsAndInteractions api={api} />
              <div style={{ marginTop: "1rem" }}>
                <ReportAiAssistant documents={documents} saving={saving} canManageModels={canManageModels} />
              </div>
            </>
          )}
          {page === "reviews" && (
            <ReviewsCenterPage
              api={api}
              run={run}
              saving={saving}
              documents={documents}
              initialDocumentId={reviewDocId}
            />
          )}
          {page === "dependents" && (
            <>
              {careBookingDraft && (
                <div style={{ marginBottom: "0.75rem" }}>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => navigate("booking-flow")}
                  >
                    العودة إلى إكمال الحجز
                  </button>
                </div>
              )}
              <DependentsPage
                api={api}
                run={run}
                saving={saving}
                onChanged={(_list, createdId) => {
                  refreshCareDependents();
                  if (createdId) {
                    setCareBookingDraft((prev) => (prev ? { ...prev, dependentId: createdId } : prev));
                  }
                }}
              />
            </>
          )}
          {page === "emergency" && (
            <>
              <SectionTitle
                title="بطاقة الطوارئ وبطاقة QR الثابتة للعيادة"
                detail="تحكّم في بطاقة الطوارئ الدائمة أو بطاقة QR الثابتة القابلة للطباعة لزيارات الطبيب والعيادة."
              />
              <EmergencySettings card={card} run={run} userName={user.name || user.email} />
              <ClinicQrPanel api={api} />
            </>
          )}
          {page === "membership" && (
            <>
              <SectionTitle title="عضوية الشركة" />
              <section className="panel">
                <h2>عضوية الشركة</h2>
                <p>
                  {user.membership
                    ? `عضوية نشطة في ${user.membership.company?.portalLabel || user.membership.company?.name || "شركتك"}.`
                    : "حسابك الشخصي متاح. لو عندك دعوة شركة، استخدم الكود اللي استلمته."}
                </p>
                {user.membership && <button className="secondary" onClick={() => navigate("emergency")}>بطاقتي · QR</button>}
                {user.membership?.company?.supportEmail && (
                  <p>
                    <a
                      className="quiet"
                      href={`mailto:${user.membership.company.supportEmail}`}
                    >
                      التواصل مع دعم الشركة
                    </a>
                  </p>
                )}
                <InviteForm
                  run={async (action) => {
                    await run(action);
                    api("/me").then(setUser).catch(setError);
                  }}
                />
              </section>
            </>
          )}
        </>
      )}
      {showPrintReport && (
        <MedicalSummaryPrintModal
          api={api}
          onClose={() => setShowPrintReport(false)}
        />
      )}
    </WorkspaceShell>
  );
}

class PortalErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed) {
      return (
        <main className="emergency-page">
          <Brand />
          <section className="panel">
            <h1>حدث خطأ غير متوقع في عرض الصفحة</h1>
            <p>حدّث الصفحة أو أعد المحاولة.</p>
            <button onClick={() => location.reload()}>تحديث الصفحة</button>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}

const route = location.pathname.replace(/\/$/, "") || "/";
const Root = {
  "/": Portal,
  "/individual": Portal,
  "/organizations": Portal,
  "/emergency-card": Portal,
  "/login": AccessPage,
  "/e": EmergencyPage,
}[route];
createRoot(document.getElementById("root")).render(
  <PortalErrorBoundary>
    {Root ? <Root /> : <PublicInformation page={route} Brand={Brand} />}
  </PortalErrorBoundary>,
);
