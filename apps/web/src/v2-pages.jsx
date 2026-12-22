import React, { useEffect, useState } from "react";
import QRCode from "qrcode";
import { SectionTitle, Stat } from "./workspace.jsx";

const numFmt = new Intl.NumberFormat("ar-EG-u-nu-latn");
const dateFmt = (v) => {
  if (!v) return "—";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
};
const dateTimeFmt = (v) => {
  if (!v) return "—";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  const hh = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `${dateFmt(d)} ${hh}:${min}`;
};
const docStatusLabels = {
  QUEUED: "بانتظار المعالجة",
  PROCESSING: "قيد القراءة",
  REVIEW: "جاهز للمراجعة",
  NEEDS_TYPE_CONFIRMATION: "يحتاج تأكيد نوع المستند",
  NEEDS_INFO: "يحتاج معلومات إضافية",
  APPROVED: "معتمَد",
  REJECTED: "مرفوض",
  FAILED: "تعذّرت القراءة",
};
function formatIsoDay(isoDay) {
  if (typeof isoDay !== "string") return "";
  const parts = isoDay.slice(0, 10).split("-");
  if (parts.length !== 3) return isoDay;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}
function formatShortIsoDay(isoDay) {
  if (typeof isoDay !== "string") return "";
  const parts = isoDay.slice(0, 10).split("-");
  if (parts.length !== 3) return isoDay;
  return `${parts[2]}/${parts[1]}`;
}
function humanModelName(raw) {
  const value = String(raw || "").trim();
  if (!value) return "غير محدد";
  if (value === "manual") return "مراجعة يدوية";
  const [prefix, rest] = value.includes(":") ? value.split(/:(.+)/) : ["", value];
  const name = (rest || value).trim();
  if (prefix === "gemini" || /^gemini/i.test(name)) return `جوجل جيميني (${name.replace(/^gemini[- ]?/i, "") || "الافتراضي"})`;
  if (prefix === "openai" || /^gpt/i.test(name)) return `أوبن إيه آي (${name})`;
  if (prefix === "claude" || /^claude/i.test(name)) return `كلود (${name.replace(/^claude[- ]?/i, "")})`;
  if (prefix === "local") return `نموذج محلي (${name})`;
  return value;
}

const relationLabels = {
  SPOUSE: "الزوج / الزوجة",
  CHILD: "ابن / ابنة",
  PARENT: "الوالد / الوالدة",
  OTHER: "قريب",
};

const reviewTargetLabels = {
  CALL_CENTER: "كول سنتر الشركة",
  DOCTOR: "طبيب / مستشفى (خيار إضافي)",
};

const reviewStatusLabels = {
  SUBMITTED: "بانتظار المراجعة",
  IN_REVIEW: "قيد المراجعة",
  VERIFIED: "تمت المراجعة والاعتماد ✓",
  NEEDS_CLARIFICATION: "يحتاج توضيح / صورة أوضح",
  REFERRED_TO_DOCTOR: "محوّل لطبيب اختياري",
  CLOSED: "مغلق",
};

const notifKindLabels = {
  DOCTOR_REPORT: "تقرير طبيب",
  SHARED_DOCUMENT: "مستند مشترك",
  REVIEW_UPDATE: "تحديث مراجعة الكول سنتر / الطبيب",
  TASK_REMINDER: "تذكير موعد",
  QUOTA_UPDATE: "تحديث الحصة",
  SYSTEM: "إشعار النظام",
};

const severityStyles = {
  HIGH: {
    bg: "#fef2f2",
    border: "#dc2626",
    color: "#991b1b",
    label: "تحذير مرتفع",
  },
  MEDIUM: {
    bg: "#fffbeb",
    border: "#d97706",
    color: "#92400e",
    label: "تنبيه متوسط",
  },
  LOW: {
    bg: "#eff6ff",
    border: "#163569",
    color: "#163569",
    label: "ملاحظة",
  },
};

function defaultTargetPageForNotification(n) {
  if (n?.targetPage) return n.targetPage;
  switch (n?.kind) {
    case "DOCTOR_REPORT":
    case "SHARED_DOCUMENT":
      return "documents";
    case "REVIEW_UPDATE":
      return "reviews";
    case "QUOTA_UPDATE":
      return "support";
    case "TASK_REMINDER":
      return "tasks";
    default:
      return "overview";
  }
}

export function NotificationsBell({ api, onNavigate, onTaskChanged }) {
  const [open, setOpen] = useState(false);
  const [dismissedIds, setDismissedIds] = useState({});
  const [notifiedIds, setNotifiedIds] = useState({});
  const [browserPerm, setBrowserPerm] = useState(
    typeof window !== "undefined" && "Notification" in window ? window.Notification.permission : "unsupported",
  );
  const [data, setData] = useState({
    items: [],
    unreadCount: 0,
    upcomingTasks: [],
    dueNowTasks: [],
  });

  const load = () => {
    api("/me/notifications")
      .then((res) => {
        const next = res ?? { items: [], unreadCount: 0, upcomingTasks: [], dueNowTasks: [] };
        setData(next);
        if (
          typeof window !== "undefined" &&
          "Notification" in window &&
          window.Notification.permission === "granted" &&
          Array.isArray(next.dueNowTasks)
        ) {
          for (const task of next.dueNowTasks) {
            setNotifiedIds((prev) => {
              if (prev[task.id]) return prev;
              try {
                const notif = new window.Notification("تذكير من mediTrust", {
                  body: `${task.title} · ${dateTimeFmt(task.dueAt)}`,
                });
                notif.onclick = () => {
                  window.focus();
                  onNavigate?.("tasks");
                  notif.close();
                };
              } catch {}
              return { ...prev, [task.id]: true };
            });
          }
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    load();
    const timer = setInterval(load, 30_000);
    return () => clearInterval(timer);
  }, []);

  const dueNow = (data.dueNowTasks ?? []).filter((t) => !dismissedIds[t.id]);
  const totalBadge = (data.unreadCount || 0) + (data.upcomingTasks?.length || 0);

  return (
    <div style={{ position: "relative" }}>
      <button
        type="button"
        className="ghost"
        aria-label="الإشعارات والتنبيهات"
        title="الإشعارات والتنبيهات"
        onClick={() => {
          setOpen((v) => !v);
          load();
        }}
        style={{ position: "relative", paddingInline: "0.65rem" }}
      >
        <span aria-hidden="true">🔔</span>
        {totalBadge > 0 && (
          <span
            style={{
              position: "absolute",
              top: "-4px",
              left: "-4px",
              background: "#b42318",
              color: "#fff",
              borderRadius: "999px",
              fontSize: "0.7rem",
              fontWeight: 700,
              minWidth: "18px",
              height: "18px",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "0 4px",
            }}
          >
            {numFmt.format(totalBadge)}
          </span>
        )}
      </button>

      {dueNow.length > 0 && (
        <div
          role="alert"
          style={{
            position: "fixed",
            bottom: "1.25rem",
            insetInlineEnd: "1.25rem",
            zIndex: 80,
            width: "min(370px, calc(100vw - 2rem))",
            display: "grid",
            gap: "0.6rem",
          }}
        >
          {dueNow.slice(0, 2).map((task) => (
            <div
              key={task.id}
              className="panel"
              style={{
                margin: 0,
                border: "2px solid #163569",
                background: "#fff",
                boxShadow: "0 14px 36px rgba(16, 38, 50, 0.22)",
              }}
            >
              <small style={{ color: "#b42318", fontWeight: 700, display: "block" }}>
                ⏰ حان الموعد الآن · {dateTimeFmt(task.dueAt)}
              </small>
              <strong style={{ display: "block", margin: "0.25rem 0 0.6rem" }}>
                {task.title}
              </strong>
              <div className="actions" style={{ flexWrap: "wrap", gap: "0.4rem" }}>
                <button
                  type="button"
                  onClick={async () => {
                    await api(`/me/tasks/${task.id}/state`, { body: { completed: true } }).catch(() => {});
                    setDismissedIds((prev) => ({ ...prev, [task.id]: true }));
                    load();
                    onTaskChanged?.();
                  }}
                >
                  تم الإنجاز ✓
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    setDismissedIds((prev) => ({ ...prev, [task.id]: true }));
                    onNavigate?.("tasks");
                  }}
                >
                  فتح المواعيد
                </button>
                <button
                  type="button"
                  className="ghost"
                  onClick={() => setDismissedIds((prev) => ({ ...prev, [task.id]: true }))}
                >
                  إغلاق
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {open && (
        <div
          className="panel"
          style={{
            position: "fixed",
            top: "4.25rem",
            insetInlineEnd: "0.75rem",
            width: "min(380px, calc(100vw - 1.5rem))",
            maxHeight: "72vh",
            overflowY: "auto",
            zIndex: 60,
            boxShadow: "0 14px 36px rgba(15, 23, 42, 0.18)",
          }}
        >
          <header className="section-head" style={{ marginBottom: "0.5rem" }}>
            <h3 style={{ margin: 0 }}>الإشعارات والتذكيرات</h3>
            <div className="actions">
              {data.unreadCount > 0 && (
                <button
                  type="button"
                  className="ghost"
                  onClick={async () => {
                    await api("/me/notifications/read-all", { body: {} }).catch(() => {});
                    load();
                  }}
                >
                  قراءة الكل
                </button>
              )}
              <button type="button" className="ghost" onClick={() => setOpen(false)}>
                ×
              </button>
            </div>
          </header>

          {browserPerm === "default" && (
            <div style={{ marginBottom: "0.65rem", padding: "0.5rem 0.65rem", borderRadius: "8px", background: "#f4f7fc", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
              <small>تصلك تذكيرات الأدوية والمواعيد عبر البريد الإلكتروني، ويمكنك أيضًا تفعيل إشعارات المتصفح.</small>
              <button
                type="button"
                className="secondary"
                onClick={async () => {
                  try {
                    const perm = await window.Notification.requestPermission();
                    setBrowserPerm(perm);
                    if (perm === "granted" && "serviceWorker" in navigator && "PushManager" in window) {
                      const reg = await navigator.serviceWorker.register("/sw.js");
                      const vapid = await api("/me/push/vapid-public-key").catch(() => null);
                      if (vapid?.publicKey) {
                        const padding = "=".repeat((4 - (vapid.publicKey.length % 4)) % 4);
                        const base64 = (vapid.publicKey + padding).replace(/-/g, "+").replace(/_/g, "/");
                        const raw = window.atob(base64);
                        const applicationServerKey = new Uint8Array([...raw].map((c) => c.charCodeAt(0)));
                        const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
                        const json = sub.toJSON();
                        if (json.endpoint && json.keys?.p256dh && json.keys?.auth) {
                          await api("/me/push/subscribe", {
                            body: { endpoint: json.endpoint, p256dh: json.keys.p256dh, auth: json.keys.auth },
                          }).catch(() => {});
                        }
                      }
                    }
                  } catch {}
                }}
              >
                تفعيل
              </button>
            </div>
          )}

          {browserPerm === "denied" && (
            <div style={{ marginBottom: "0.65rem", padding: "0.5rem 0.65rem", borderRadius: "8px", background: "#fff7ed", color: "#9a3412" }}>
              <small>تم رفض إشعارات المتصفح — ستصلك تذكيرات الأدوية والمواعيد تلقائيًا عبر البريد الإلكتروني.</small>
            </div>
          )}

          {data.upcomingTasks?.length > 0 && (
            <div style={{ marginBottom: "0.75rem" }}>
              <small style={{ fontWeight: 700, color: "#163569" }}>
                مواعيد وأدوية خلال 48 ساعة القادمة
              </small>
              {data.upcomingTasks.map((t) => (
                <div
                  key={t.id}
                  className="record"
                  style={{
                    background: "#f0f5fc",
                    padding: "0.5rem 0.65rem",
                    borderRadius: "8px",
                    marginTop: "0.35rem",
                    cursor: "pointer",
                  }}
                  onClick={() => {
                    setOpen(false);
                    onNavigate?.("tasks");
                  }}
                >
                  <div>
                    <strong>◷ {t.title}</strong>
                    <small>{dateTimeFmt(t.dueAt)}</small>
                  </div>
                  <small style={{ color: "#163569", fontWeight: 600 }}>فتح ←</small>
                </div>
              ))}
            </div>
          )}

          {!data.items?.length && !data.upcomingTasks?.length && (
            <p className="empty">لا توجد إشعارات جديدة حاليًا.</p>
          )}

          {data.items?.map((n) => {
            const target = defaultTargetPageForNotification(n);
            return (
              <div
                key={n.id}
                className="record"
                style={{
                  background: n.readAt ? "transparent" : "#edf3fc",
                  padding: "0.55rem 0.65rem",
                  borderRadius: "8px",
                  marginBottom: "0.35rem",
                  cursor: "pointer",
                }}
                onClick={async () => {
                  if (!n.readAt) {
                    await api(`/me/notifications/${n.id}/read`, { body: {} }).catch(() => {});
                    load();
                  }
                  setOpen(false);
                  onNavigate?.(target);
                }}
              >
                <div>
                  <small style={{ color: "#163569", fontWeight: 600 }}>
                    {notifKindLabels[n.kind] || "إشعار"} · {dateTimeFmt(n.createdAt)}
                  </small>
                  <strong>{n.title}</strong>
                  <small>{n.body}</small>
                </div>
                <div style={{ display: "grid", justifyItems: "end", gap: "0.25rem", alignSelf: "start" }}>
                  {!n.readAt && (
                    <span className="badge active">
                      جديد
                    </span>
                  )}
                  <small style={{ color: "#163569", fontWeight: 600 }}>فتح ←</small>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function LabTrendChart({ series }) {
  const points = series.points ?? [];
  if (!points.length) return null;
  const width = 460;
  const height = 160;
  const padX = 36;
  const padY = 22;
  const vals = points.map((p) => p.value);
  let minVal = Math.min(...vals);
  let maxVal = Math.max(...vals);
  if (series.range?.min != null) minVal = Math.min(minVal, series.range.min);
  if (series.range?.max != null) maxVal = Math.max(maxVal, series.range.max);
  if (minVal === maxVal) {
    minVal -= 1;
    maxVal += 1;
  }
  const span = maxVal - minVal;
  const xOf = (idx) =>
    points.length === 1
      ? width / 2
      : padX + (idx / (points.length - 1)) * (width - padX * 2);
  const yOf = (val) =>
    height - padY - ((val - minVal) / span) * (height - padY * 2);

  const linePath = points
    .map((p, idx) => `${idx === 0 ? "M" : "L"} ${xOf(idx).toFixed(1)} ${yOf(p.value).toFixed(1)}`)
    .join(" ");

  const latest = points[points.length - 1];
  const statusMap = {
    NORMAL: { text: "ضمن المدى الطبيعي", color: "#166534", bg: "#dcfce7" },
    HIGH: { text: "أعلى من الطبيعي", color: "#991b1b", bg: "#fee2e2" },
    LOW: { text: "أقل من الطبيعي", color: "#92400e", bg: "#fef3c7" },
    UNKNOWN: { text: "مسجّل", color: "#163569", bg: "#e8f0fe" },
  };
  const badge = statusMap[latest.status] || statusMap.UNKNOWN;

  return (
    <div
      style={{
        border: "1px solid var(--line)",
        borderRadius: "12px",
        padding: "0.9rem",
        marginBottom: "0.85rem",
        background: "#fff",
      }}
    >
      <div className="section-head" style={{ marginBottom: "0.5rem" }}>
        <div>
          <strong style={{ fontSize: "1.02rem" }}>{series.testName}</strong>
          <small style={{ display: "block" }}>
            آخر قراءة: {latest.value} {series.unit || latest.unit || ""}
            {series.rangeText ? ` · المدى المرجعي: ${series.rangeText}` : ""}
          </small>
        </div>
        <span
          className="badge"
          style={{ background: badge.bg, color: badge.color, fontWeight: 700 }}
        >
          {badge.text}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: "100%", height: "auto", maxHeight: "175px", display: "block" }}
        role="img"
        aria-label={`رسم بياني لتطور ${series.testName}`}
      >
        {series.range?.min != null && series.range?.max != null && (
          <rect
            x={padX}
            y={yOf(series.range.max)}
            width={width - padX * 2}
            height={Math.max(2, yOf(series.range.min) - yOf(series.range.max))}
            fill="#dcfce7"
            opacity="0.55"
          />
        )}
        <line
          x1={padX}
          y1={height - padY}
          x2={width - padX}
          y2={height - padY}
          stroke="#cbd5e1"
          strokeWidth="1"
        />
        {points.length > 1 && (
          <path
            d={linePath}
            fill="none"
            stroke="#163569"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
        {points.map((p, idx) => {
          const cx = xOf(idx);
          const cy = yOf(p.value);
          const fill =
            p.status === "HIGH"
              ? "#dc2626"
              : p.status === "LOW"
                ? "#d97706"
                : "#163569";
          return (
            <g key={p.id || idx}>
              <circle cx={cx} cy={cy} r="5" fill={fill} stroke="#fff" strokeWidth="1.5">
                <title>{`${p.value} ${p.unit || ""} (${dateFmt(p.date)})`}</title>
              </circle>
              <text
                x={cx}
                y={Math.max(12, cy - 8)}
                textAnchor="middle"
                fontSize="10"
                fill="#0f172a"
                fontWeight="600"
              >
                {p.value}
              </text>
              <text
                x={cx}
                y={height - 6}
                textAnchor="middle"
                fontSize="9"
                fill="#475569"
              >
                {String(p.date || "").slice(5, 10)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function LabTrendsAndInteractions({ api }) {
  const [trends, setTrends] = useState(null);
  const [trendsErr, setTrendsErr] = useState(null);
  const [candidateDrug, setCandidateDrug] = useState("");
  const [candidateDose, setCandidateDose] = useState("");
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState(null);
  const [checkErr, setCheckErr] = useState(null);

  useEffect(() => {
    api("/me/lab-trends")
      .then((res) => setTrends(res?.series ?? []))
      .catch((err) => setTrendsErr(err?.message || "تعذّر تحميل اتجاهات التحاليل."));
  }, []);

  async function runCheck(event) {
    event?.preventDefault();
    if (checking) return;
    setChecking(true);
    setCheckErr(null);
    try {
      const res = await api("/me/drug-interactions", {
        body: {
          ...(candidateDrug.trim() ? { candidateDrug: candidateDrug.trim() } : {}),
          ...(candidateDose.trim() ? { candidateDose: candidateDose.trim() } : {}),
        },
      });
      setResult(res);
    } catch (err) {
      setCheckErr(err?.message || "تعذّر إجراء فحص التعارضات.");
    } finally {
      setChecking(false);
    }
  }

  return (
    <>
      <SectionTitle
        title="تحليل نتائج التحاليل وفحص التعارضات"
        detail="تتبّع تطور القيم المخبرية مع الوقت وافحص تعارض أدويتك وحساسياتك تلقائيًا."
      />
      <div className="two-col">
        <section className="panel">
          <h2>📈 تطور نتائج التحاليل</h2>
          {trendsErr && <p className="error" role="alert">{trendsErr}</p>}
          {trends === null && !trendsErr && <p role="status">جاري تحليل نتائجك المخبرية…</p>}
          {trends && !trends.length && (
            <p className="empty">
              لا توجد نتائج تحاليل رقمية معتمدة بعد. أضف أو اعتمد نتائج تحاليل (مثل HbA1c أو Hemoglobin أو Vitamin D) لتظهر رسومها البيانية هنا.
            </p>
          )}
          {trends?.map((s) => (
            <LabTrendChart key={s.key || s.testName} series={s} />
          ))}
        </section>

        <section className="panel">
          <h2>⚠ فحص تعارض الأدوية والحساسية</h2>
          <p className="muted">
            يقارن أدويتك وحساسياتك الحالية في السجل الطبي، ويمكنك كتابة اسم دواء جديد لفحصه قبل تناوله.
          </p>
          <form className="form" onSubmit={runCheck}>
            <label>
              دواء جديد تريد فحصه (اختياري)
              <input
                value={candidateDrug}
                onChange={(e) => setCandidateDrug(e.target.value)}
                maxLength={180}
                placeholder="مثال: Aspirin أو Augmentin"
              />
            </label>
            <label>
              الجرعة (اختياري)
              <input
                value={candidateDose}
                onChange={(e) => setCandidateDose(e.target.value)}
                maxLength={180}
                placeholder="مثال: 100mg يوميًا"
              />
            </label>
            <button disabled={checking}>
              {checking ? "جاري فحص التعارضات…" : "فحص التعارضات الآن"}
            </button>
          </form>
          {checkErr && <p className="error" role="alert">{checkErr}</p>}
          {result && (
            <div style={{ marginTop: "1rem" }}>
              <p style={{ fontWeight: 600 }}>{result.summary}</p>
              {result.warnings?.map((w, idx) => {
                const st = severityStyles[w.severity] || severityStyles.LOW;
                return (
                  <div
                    key={idx}
                    style={{
                      background: st.bg,
                      borderRight: `4px solid ${st.border}`,
                      borderRadius: "8px",
                      padding: "0.7rem 0.85rem",
                      marginBottom: "0.6rem",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
                      <strong style={{ color: st.color }}>{w.title}</strong>
                      <small style={{ color: st.color, fontWeight: 700 }}>{st.label}</small>
                    </div>
                    <p style={{ margin: "0.35rem 0" }}>{w.detail}</p>
                    {w.recommendation && (
                      <small style={{ color: "#334155" }}>التوصية: {w.recommendation}</small>
                    )}
                  </div>
                );
              })}
              {!result.warnings?.length && (
                <p className="notice">لم يتم رصد تعارضات واضحة.</p>
              )}
              <small className="muted" style={{ display: "block", marginTop: "0.5rem" }}>
                {result.disclaimer}
              </small>
            </div>
          )}
        </section>
      </div>
    </>
  );
}

export function ClinicQrPanel({ api }) {
  const [pass, setPass] = useState(null);
  const [qrImg, setQrImg] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState(null);

  async function renderPrintableQr(qrPayload) {
    const rawQr = await QRCode.toDataURL(qrPayload, {
      width: 380,
      margin: 3,
      errorCorrectionLevel: "M",
    });
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = 480;
          canvas.height = 580;
          const ctx = canvas.getContext("2d");
          if (!ctx) return resolve(rawQr);
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.strokeStyle = "#d5e0f0";
          ctx.lineWidth = 4;
          ctx.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);
          ctx.fillStyle = "#163569";
          ctx.font = "bold 22px sans-serif";
          ctx.textAlign = "center";
          ctx.fillText("mediTrust · بطاقة المريض للعيادة", canvas.width / 2, 54);
          ctx.drawImage(img, 50, 82, 380, 380);
          ctx.fillStyle = "#374151";
          ctx.font = "16px sans-serif";
          ctx.fillText("بطاقة QR ثابتة ودائمة لزيارات الطبيب", canvas.width / 2, 508);
          ctx.fillStyle = "#6b7280";
          ctx.font = "14px sans-serif";
          ctx.fillText("امسح الرمز في بوابة الطبيب لفتح الملف الطبي", canvas.width / 2, 538);
          resolve(canvas.toDataURL("image/png"));
        } catch {
          resolve(rawQr);
        }
      };
      img.onerror = () => resolve(rawQr);
      img.src = rawQr;
    });
  }

  useEffect(() => {
    let active = true;
    api("/me/clinic-qr")
      .then(async (res) => {
        if (!active || !res?.active || !res.pass) return;
        setPass(res.pass);
        if (res.pass.qrPayload) {
          const imgUrl = await renderPrintableQr(res.pass.qrPayload);
          if (active) setQrImg(imgUrl);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  async function generate(rotate = false) {
    if (busy) return;
    if (
      rotate &&
      !window.confirm("استبدال الكود سيوقف النسخ المطبوعة السابقة فورًا. هل تريد المتابعة؟")
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await api("/me/clinic-qr", {
        body: rotate ? { rotate: true } : {},
      });
      setPass(created);
      const url = await renderPrintableQr(created.qrPayload);
      setQrImg(url);
    } catch (err) {
      setError(err?.message || "تعذّر إنشاء بطاقة QR الثابتة.");
    } finally {
      setBusy(false);
    }
  }

  async function revoke() {
    if (busy) return;
    if (
      !window.confirm("إيقاف الكود سيعطّل جميع النسخ المطبوعة الحالية. هل تريد المتابعة؟")
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api("/me/clinic-qr/revoke", { body: {} });
      setPass(null);
      setQrImg("");
    } catch (err) {
      setError(err?.message || "تعذّر إيقاف الكود.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel" style={{ marginTop: "1rem" }}>
      <header className="section-head">
        <div>
          <h2>بطاقة QR الثابتة للمريض (لزيارات الطبيب والعيادة)</h2>
          <p className="muted" style={{ margin: 0 }}>
            كود QR ثابت ودائم باسمك يمكنك طباعته والاحتفاظ به معك؛ يعرض للطبيب عند المسح حساسياتك وأدويتك وآخر تحاليلك فورًا، ويمكنك استبداله أو إيقافه في أي وقت.
          </p>
        </div>
        {pass?.token && (
          <span className="badge active">
            ✓ دائم · قابل للطباعة
          </span>
        )}
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      {pass?.token && qrImg ? (
        <div className="two-col" style={{ alignItems: "center", marginTop: "0.75rem" }}>
          <div style={{ textAlign: "center" }}>
            <img
              src={qrImg}
              alt="بطاقة QR الثابتة للمريض"
              style={{ width: "240px", maxWidth: "100%", borderRadius: "10px", border: "1px solid var(--line)" }}
            />
          </div>
          <div className="form">
            <label>
              كود العيادة الثابت (للطباعة أو إعطائه للطبيب)
              <input value={pass.token} readOnly dir="ltr" onFocus={(e) => e.currentTarget.select()} />
            </label>
            <div className="actions">
              <a
                className="button"
                href={qrImg}
                download="meditrust-patient-clinic-qr.png"
              >
                تنزيل صورة QR للطباعة (PNG)
              </a>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  navigator.clipboard?.writeText(pass.token);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
              >
                {copied ? "تم النسخ ✓" : "نسخ الكود"}
              </button>
              <button type="button" className="secondary" disabled={busy} onClick={() => generate(true)}>
                استبدال الكود بكود جديد
              </button>
              <button type="button" className="ghost danger" disabled={busy} onClick={revoke}>
                إيقاف الكود
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="actions" style={{ marginTop: "0.75rem" }}>
          <button type="button" disabled={busy} onClick={() => generate(false)}>
            {busy ? "جاري الإنشاء…" : "إنشاء بطاقة QR ثابتة وقابلة للطباعة"}
          </button>
          {pass && !pass.token && (
            <button type="button" className="secondary" disabled={busy} onClick={() => generate(true)}>
              ترقية الكود القديم إلى كود ثابت للطباعة
            </button>
          )}
        </div>
      )}
    </section>
  );
}

export function AiDraftPreview({ doc }) {
  const rows = doc?.draft?.rows;
  if (!doc) return null;
  return (
    <div
      style={{
        marginTop: "0.55rem",
        padding: "0.6rem 0.75rem",
        borderRadius: "8px",
        background: "#f8fafc",
        border: "1px solid var(--line)",
      }}
    >
      <small style={{ fontWeight: 700, color: "#163569", display: "block" }}>
        المراجعة الأولية بواسطة الموديل ({doc.provider || "يدوي"} ·{" "}
        {doc.kind === "PRESCRIPTION" ? "روشتة" : "تحليل"})
      </small>
      {Array.isArray(rows) && rows.length > 0 ? (
        <ul style={{ margin: "0.35rem 0 0", paddingInlineStart: "1.1rem", fontSize: "0.9rem" }}>
          {rows.map((r, idx) => {
            const detail = Object.entries(r.details ?? {})
              .filter(([, v]) => v)
              .map(([, v]) => v)
              .join(" · ");
            return (
              <li key={idx}>
                <strong>{r.title || "بند"}</strong>
                {detail ? ` — ${detail}` : ""}
              </li>
            );
          })}
        </ul>
      ) : (
        <small className="muted">
          {doc.status === "QUEUED" || doc.status === "PROCESSING"
            ? "جاري استخراج البيانات الأولية بواسطة الموديل…"
            : "لا توجد بنود مستخرجة تلقائيًا — راجع الملف الأصلي مباشرة."}
        </small>
      )}
    </div>
  );
}

export function ReviewsCenterPage({ api, run, saving, documents = [], initialDocumentId = "" }) {
  const [reviews, setReviews] = useState([]);
  const [directory, setDirectory] = useState({ hospitals: [], doctors: [] });
  const [loading, setLoading] = useState(true);
  const [target, setTarget] = useState("CALL_CENTER");
  const [title, setTitle] = useState("");
  const [documentId, setDocumentId] = useState(initialDocumentId || "");
  const [hospitalCompanyId, setHospitalCompanyId] = useState("");
  const [doctorUserId, setDoctorUserId] = useState("");
  const [patientNotes, setPatientNotes] = useState("");

  useEffect(() => {
    if (initialDocumentId) setDocumentId(initialDocumentId);
  }, [initialDocumentId]);

  const load = async () => {
    setLoading(true);
    try {
      const [list, dir] = await Promise.all([
        api("/me/review-requests"),
        api("/me/doctors-directory").catch(() => ({ hospitals: [], doctors: [] })),
      ]);
      setReviews(list ?? []);
      setDirectory(dir ?? { hospitals: [], doctors: [] });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const filteredDoctors = (directory.doctors ?? []).filter(
    (d) => !hospitalCompanyId || d.companyId === hospitalCompanyId,
  );

  return (
    <>
      <SectionTitle
        title="مراجعة الروشتات والتقارير (الكول سنتر وخيار الطبيب)"
        detail="بعد المراجعة الأولية بواسطة الموديل، أرسل روشتتك أو تحليلك لكول سنتر شركتك للمراجعة البشرية، أو اختر طبيبًا/مستشفى كخيار إضافي."
      />
      <div className="two-col">
        <section className="panel">
          <h2>طلبات المراجعة الخاصة بي</h2>
          {loading && <p role="status">جاري تحميل طلبات المراجعة…</p>}
          {!loading && !reviews.length && (
            <p className="empty">لم ترسل أي روشتة أو تقرير للمراجعة بعد.</p>
          )}
          {reviews.map((r) => (
            <div
              key={r.id}
              style={{
                border: "1px solid var(--line)",
                borderRadius: "10px",
                padding: "0.85rem",
                marginBottom: "0.75rem",
              }}
            >
              <div className="record" style={{ border: "none", padding: 0 }}>
                <div>
                  <strong>{r.title}</strong>
                  <small>
                    {reviewTargetLabels[r.target] || r.target}
                    {r.company?.name ? ` · ${r.company.name}` : ""}
                    {r.assignedDoctor?.displayName ? ` · د. ${r.assignedDoctor.displayName}` : ""}
                    {" · "}
                    {dateFmt(r.createdAt)}
                  </small>
                  {r.patientNotes && (
                    <small style={{ display: "block" }}>ملاحظتك: {r.patientNotes}</small>
                  )}
                </div>
                <span
                  className={`badge ${
                    r.status === "VERIFIED"
                      ? "active"
                      : r.status === "NEEDS_CLARIFICATION"
                        ? "badge-warn"
                        : ""
                  }`}
                >
                  {reviewStatusLabels[r.status] || r.status}
                </span>
              </div>
              <AiDraftPreview doc={r.document} />
              {r.reviewerNote && (
                <div
                  style={{
                    marginTop: "0.55rem",
                    padding: "0.6rem 0.75rem",
                    borderRadius: "8px",
                    background: "#edf3fc",
                    borderRight: "4px solid #163569",
                  }}
                >
                  <small style={{ fontWeight: 700, color: "#163569", display: "block" }}>
                    {r.reviewedByRole === "DOCTOR"
                      ? `رد الطبيب${r.reviewer?.displayName ? ` (${r.reviewer.displayName})` : ""}`
                      : `رد كول سنتر الشركة${r.reviewer?.displayName ? ` (${r.reviewer.displayName})` : ""}`}
                    {r.reviewedAt ? ` · ${dateTimeFmt(r.reviewedAt)}` : ""}
                  </small>
                  <p style={{ margin: "0.25rem 0 0", whiteSpace: "pre-wrap" }}>{r.reviewerNote}</p>
                </div>
              )}
            </div>
          ))}
        </section>

        <section className="panel">
          <h2>إرسال روشتة أو تقرير للمراجعة</h2>
          <form
            className="form"
            onSubmit={(event) => {
              event.preventDefault();
              run(async () => {
                await api("/me/review-requests", {
                  body: {
                    target,
                    title: title.trim(),
                    ...(documentId ? { documentId } : {}),
                    ...(target === "DOCTOR" && hospitalCompanyId ? { hospitalCompanyId } : {}),
                    ...(target === "DOCTOR" && doctorUserId ? { doctorUserId } : {}),
                    ...(patientNotes.trim() ? { patientNotes: patientNotes.trim() } : {}),
                  },
                });
                setTitle("");
                setDocumentId("");
                setHospitalCompanyId("");
                setDoctorUserId("");
                setPatientNotes("");
                await load();
              });
            }}
          >
            <label>
              جهة المراجعة
              <select
                value={target}
                onChange={(e) => {
                  setTarget(e.target.value);
                  setHospitalCompanyId("");
                  setDoctorUserId("");
                }}
              >
                <option value="CALL_CENTER">كول سنتر شركتي (المراجعة الأساسية)</option>
                <option value="DOCTOR">مراجعة اختيارية مع طبيب / مستشفى (خيار إضافي)</option>
              </select>
            </label>

            {target === "DOCTOR" && (
              <>
                <label>
                  اختر المستشفى (اختياري)
                  <select
                    value={hospitalCompanyId}
                    onChange={(e) => {
                      setHospitalCompanyId(e.target.value);
                      setDoctorUserId("");
                    }}
                  >
                    <option value="">أي مستشفى / طبيب متاح</option>
                    {(directory.hospitals ?? []).map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.name}
                      </option>
                    ))}
                  </select>
                </label>
                {filteredDoctors.length > 0 && (
                  <label>
                    اختر طبيبًا محددًا (اختياري)
                    <select
                      value={doctorUserId}
                      onChange={(e) => setDoctorUserId(e.target.value)}
                    >
                      <option value="">أي طبيب متاح في المستشفى</option>
                      {filteredDoctors.map((d) => (
                        <option key={d.userId} value={d.userId}>
                          د. {d.name} ({d.hospitalName})
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </>
            )}

            <label>
              اختر الروشتة أو التحليل المرفوع (يُرفق مع المراجعة الأولية للموديل)
              <select value={documentId} onChange={(e) => setDocumentId(e.target.value)}>
                <option value="">بدون مستند مرفق (استفسار نصي فقط)</option>
                {documents.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.kind === "PRESCRIPTION" ? "روشتة" : "تحليل"} · {dateFmt(d.createdAt)}
                    {d.mimeType === "application/pdf" ? " (PDF)" : ""}
                  </option>
                ))}
              </select>
            </label>

            <label>
              عنوان الطلب
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                minLength={2}
                maxLength={180}
                placeholder="مثال: مراجعة روشتة الباطنة أو نتيجة تحليل CBC"
              />
            </label>

            <label>
              ملاحظاتك أو سؤالك للكول سنتر / الطبيب (اختياري)
              <textarea
                rows={3}
                value={patientNotes}
                onChange={(e) => setPatientNotes(e.target.value)}
                maxLength={800}
                placeholder="اكتب أي استفسار حول الجرعات أو النتائج…"
              />
            </label>

            <button disabled={saving}>
              {target === "DOCTOR" ? "إرسال لطلب مراجعة طبيب" : "إرسال لكول سنتر الشركة"}
            </button>
          </form>
        </section>
      </div>
    </>
  );
}

function InlineDocumentViewer({ url, mimeType, title = "معاينة المستند" }) {
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [fullscreen, setFullscreen] = useState(false);
  const dragRef = React.useRef(null);
  const pinchRef = React.useRef(null);
  const isPdf = mimeType === "application/pdf";

  const clampZoom = (v) => Math.max(0.5, Math.min(4, Number(v.toFixed(2))));
  const resetView = () => {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  };

  const handlePointerDown = (e) => {
    if (isPdf) return;
    if (zoom <= 1) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragRef.current = { startX: e.clientX - offset.x, startY: e.clientY - offset.y };
  };
  const handlePointerMove = (e) => {
    if (!dragRef.current) return;
    setOffset({ x: e.clientX - dragRef.current.startX, y: e.clientY - dragRef.current.startY });
  };
  const handlePointerUp = () => {
    dragRef.current = null;
  };
  const handleTouchStart = (e) => {
    if (isPdf) return;
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchRef.current = { dist: Math.hypot(dx, dy), startZoom: zoom };
    }
  };
  const handleTouchMove = (e) => {
    if (isPdf || !pinchRef.current || e.touches.length !== 2) return;
    const dx = e.touches[0].clientX - e.touches[1].clientX;
    const dy = e.touches[0].clientY - e.touches[1].clientY;
    const nextDist = Math.hypot(dx, dy);
    if (pinchRef.current.dist > 0) {
      setZoom(clampZoom(pinchRef.current.startZoom * (nextDist / pinchRef.current.dist)));
    }
  };
  const handleTouchEnd = () => {
    pinchRef.current = null;
  };

  const renderViewport = (isFull) => (
    <div
      style={{
        display: "grid",
        gap: "0.5rem",
        height: isFull ? "100%" : "auto",
      }}
    >
      <div className="actions" style={{ flexWrap: "wrap", justifyContent: "space-between", alignItems: "center" }}>
        <div className="actions" style={{ flexWrap: "wrap", gap: "0.35rem" }}>
          {!isPdf && (
            <>
              <button
                type="button"
                className="secondary"
                style={{ minWidth: "44px", minHeight: "44px" }}
                onClick={() => setZoom((z) => clampZoom(z + 0.35))}
                aria-label="تكبير الصورة"
              >
                +
              </button>
              <button
                type="button"
                className="secondary"
                style={{ minWidth: "44px", minHeight: "44px" }}
                onClick={() => setZoom((z) => clampZoom(z - 0.35))}
                aria-label="تصغير الصورة"
              >
                −
              </button>
              <button
                type="button"
                className="ghost"
                style={{ minHeight: "44px" }}
                onClick={resetView}
              >
                {Math.round(zoom * 100)}%
              </button>
            </>
          )}
          <button
            type="button"
            className="secondary"
            style={{ minHeight: "44px" }}
            onClick={() => setFullscreen((f) => !f)}
          >
            {isFull ? "إغلاق ملء الشاشة ×" : "ملء الشاشة ⛶"}
          </button>
        </div>
        <a
          className="quiet"
          href={url}
          target="_blank"
          rel="noreferrer"
        >
          فتح في نافذة جديدة ↗
        </a>
      </div>

      {isPdf ? (
        <iframe
          title={title}
          src={url}
          style={{
            width: "100%",
            height: isFull ? "calc(100vh - 110px)" : "380px",
            border: "1px solid var(--line)",
            borderRadius: "10px",
            background: "#fff",
          }}
        />
      ) : (
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onWheel={(e) => {
            if (e.ctrlKey || isFull) {
              e.preventDefault();
              setZoom((z) => clampZoom(z + (e.deltaY < 0 ? 0.2 : -0.2)));
            }
          }}
          style={{
            position: "relative",
            overflow: "hidden",
            width: "100%",
            height: isFull ? "calc(100vh - 110px)" : "340px",
            border: "1px solid var(--line)",
            borderRadius: "10px",
            background: "#0f172a",
            display: "grid",
            placeItems: "center",
            touchAction: zoom > 1 ? "none" : "pinch-zoom",
            cursor: zoom > 1 ? "grab" : "zoom-in",
          }}
          onDoubleClick={() => setZoom((z) => (z > 1 ? 1 : 2))}
        >
          <img
            src={url}
            alt={title}
            draggable={false}
            style={{
              maxWidth: "100%",
              maxHeight: "100%",
              objectFit: "contain",
              transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})`,
              transformOrigin: "center center",
              transition: dragRef.current ? "none" : "transform 0.12s ease",
              userSelect: "none",
            }}
          />
        </div>
      )}
    </div>
  );

  return (
    <>
      {renderViewport(false)}
      {fullscreen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 100,
            background: "rgba(15, 23, 42, 0.92)",
            padding: "1rem",
            display: "grid",
            gridTemplateRows: "1fr",
          }}
        >
          <div style={{ background: "#fff", borderRadius: "14px", padding: "0.85rem", overflow: "hidden" }}>
            {renderViewport(true)}
          </div>
        </div>
      )}
    </>
  );
}

export function CallCenterWorkspace({ api, run, saving }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [filter, setFilter] = useState("ALL");
  const [notesById, setNotesById] = useState({});
  const [referDocById, setReferDocById] = useState({});

  const load = async () => {
    try {
      const res = await api("/call-center/workspace");
      setData(res);
      setErr(null);
    } catch (e) {
      setErr(e?.message || "بوابة الكول سنتر متاحة لموظفي الكول سنتر ومسؤولي الشركة.");
    }
  };

  useEffect(() => {
    load();
  }, []);

  if (err) {
    return (
      <section className="panel">
        <SectionTitle title="بوابة الكول سنتر" />
        <p className="error" role="alert">{err}</p>
      </section>
    );
  }
  if (!data) {
    return (
      <section className="panel">
        <p role="status">جاري تحميل بوابة الكول سنتر…</p>
      </section>
    );
  }

  const items = (data.items ?? []).filter((i) => filter === "ALL" || i.status === filter);
  const doctors = data.doctors ?? [];

  return (
    <>
      <SectionTitle
        title="بوابة الكول سنتر — مراجعة الروشتات والتقارير"
        detail="راجع الروشتات والتحاليل بعد القراءة الأولية للموديلز، اعتمد المراجعة أو اطلب توضيحًا أو حوّلها لطبيب اختياري."
      />
      <div className="stat-grid" style={{ marginBottom: "1rem" }}>
        <Stat icon="🎧" label="بانتظار الكول سنتر" value={data.counts?.submitted ?? 0} />
        <Stat icon="◷" tone="amber" label="قيد المراجعة" value={data.counts?.inReview ?? 0} />
        <Stat icon="✓" tone="mint" label="تمت المراجعة" value={data.counts?.verified ?? 0} />
        <Stat icon="✚" tone="blue" label="محوّل لطبيب اختياري" value={data.counts?.referredToDoctor ?? 0} />
      </div>

      <section className="panel">
        <div className="segmented" style={{ marginBottom: "1rem" }}>
          {[
            ["ALL", "الكل"],
            ["SUBMITTED", "بانتظار المراجعة"],
            ["IN_REVIEW", "قيد المراجعة"],
            ["VERIFIED", "معتمدة"],
            ["NEEDS_CLARIFICATION", "تحتاج توضيح"],
            ["REFERRED_TO_DOCTOR", "محوّلة لطبيب"],
          ].map(([id, text]) => (
            <button
              key={id}
              type="button"
              className={filter === id ? "is-active" : ""}
              onClick={() => setFilter(id)}
            >
              {text}
            </button>
          ))}
        </div>

        {!items.length && <p className="empty">لا توجد طلبات مراجعة في هذه الحالة.</p>}

        {items.map((item) => (
          <div
            key={item.id}
            style={{
              border: "1px solid var(--line)",
              borderRadius: "10px",
              padding: "0.9rem",
              marginBottom: "0.85rem",
            }}
          >
            <div className="record" style={{ border: "none", padding: 0 }}>
              <div>
                <strong>{item.title}</strong>
                <small>
                  العميل: {item.patient?.user?.displayName || item.patient?.user?.email}
                  {item.company?.name ? ` · ${item.company.name}` : ""}
                  {" · "}
                  {reviewTargetLabels[item.target] || item.target}
                  {" · "}
                  {dateTimeFmt(item.createdAt)}
                </small>
                {item.patientNotes && (
                  <small style={{ display: "block", marginTop: "0.2rem" }}>
                    ملاحظة العميل: {item.patientNotes}
                  </small>
                )}
              </div>
              <div className="actions">
                <span className={`badge ${item.status === "VERIFIED" ? "active" : ""}`}>
                  {reviewStatusLabels[item.status] || item.status}
                </span>
              </div>
            </div>

            {item.documentId ? (
              <div className="review-grid" style={{ marginTop: "0.75rem", alignItems: "start" }}>
                <InlineDocumentViewer
                  url={`/v1/call-center/reviews/${item.id}/document`}
                  mimeType={item.document?.mimeType}
                  title={`مستند المراجعة: ${item.title}`}
                />
                <div>
                  <AiDraftPreview doc={item.document} />
                </div>
              </div>
            ) : (
              <AiDraftPreview doc={item.document} />
            )}

            {item.reviewerNote && (
              <small style={{ display: "block", marginTop: "0.45rem", color: "#163569" }}>
                آخر رد مسجّل: {item.reviewerNote}
              </small>
            )}

            <div className="form" style={{ marginTop: "0.65rem", gap: "0.5rem" }}>
              <textarea
                rows={2}
                placeholder="اكتب ملاحظة الكول سنتر أو تأكيد القراءة للعميل…"
                value={notesById[item.id] ?? ""}
                onChange={(e) => setNotesById((p) => ({ ...p, [item.id]: e.target.value }))}
                maxLength={1000}
              />
              {doctors.length > 0 && (
                <select
                  value={referDocById[item.id] ?? ""}
                  onChange={(e) => setReferDocById((p) => ({ ...p, [item.id]: e.target.value }))}
                >
                  <option value="">(اختياري عند التحويل لطبيب) أي طبيب متاح</option>
                  {doctors.map((d) => (
                    <option key={d.userId} value={`${d.companyId}|${d.userId}`}>
                      تحويل إلى د. {d.name} ({d.hospitalName})
                    </option>
                  ))}
                </select>
              )}
              <div className="actions" style={{ flexWrap: "wrap" }}>
                {[
                  ["VERIFIED", "اعتماد المراجعة ✓", ""],
                  ["IN_REVIEW", "قيد المراجعة", "secondary"],
                  ["NEEDS_CLARIFICATION", "طلب توضيح / صورة أوضح", "secondary"],
                  ["REFERRED_TO_DOCTOR", "تحويل لطبيب اختياري", "ghost"],
                  ["CLOSED", "إغلاق", "ghost"],
                ].map(([status, text, cls]) => (
                  <button
                    key={status}
                    type="button"
                    className={cls}
                    disabled={saving}
                    onClick={() => {
                      const refVal = (referDocById[item.id] || "").split("|");
                      run(async () => {
                        await api(`/call-center/reviews/${item.id}/decide`, {
                          body: {
                            status,
                            ...(notesById[item.id]?.trim()
                              ? { reviewerNote: notesById[item.id].trim() }
                              : {}),
                            ...(status === "REFERRED_TO_DOCTOR" && refVal[0]
                              ? { referToHospitalId: refVal[0] }
                              : {}),
                            ...(status === "REFERRED_TO_DOCTOR" && refVal[1]
                              ? { referToDoctorId: refVal[1] }
                              : {}),
                          },
                        });
                        await load();
                      });
                    }}
                  >
                    {text}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ))}
      </section>
    </>
  );
}

function DependentQrPreview({ url, name }) {
  const [qr, setQr] = useState("");
  useEffect(() => {
    let active = true;
    if (!url) return;
    QRCode.toDataURL(url, { width: 200, margin: 3, errorCorrectionLevel: "M" })
      .then((dataUrl) => {
        if (active) setQr(dataUrl);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [url]);
  if (!qr) return null;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", marginTop: "0.6rem" }}>
      <img
        src={qr}
        alt={`بطاقة طوارئ ${name}`}
        style={{ width: "92px", borderRadius: "8px", border: "1px solid var(--line)" }}
      />
      <div style={{ display: "grid", gap: "0.3rem" }}>
        <small style={{ color: "#163569", fontWeight: 700 }}>بطاقة الطوارئ مفعّلة ✓</small>
        <div className="actions">
          <a className="quiet" href={url} target="_blank" rel="noreferrer">
            فتح البطاقة
          </a>
          <a className="quiet" href={qr} download={`emergency-${name}.png`}>
            تنزيل QR
          </a>
        </div>
      </div>
    </div>
  );
}

export function DependentsPage({ api, run, saving }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({
    fullName: "",
    relation: "CHILD",
    birthDate: "",
    bloodType: "",
    allergies: "",
    conditions: "",
    medications: "",
    emergencyNotes: "",
  });

  const load = async () => {
    setLoading(true);
    try {
      setItems(await api("/me/dependents"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const resetForm = () => {
    setEditing(null);
    setForm({
      fullName: "",
      relation: "CHILD",
      birthDate: "",
      bloodType: "",
      allergies: "",
      conditions: "",
      medications: "",
      emergencyNotes: "",
    });
  };

  const startEdit = (d) => {
    setEditing(d);
    setForm({
      fullName: d.fullName || "",
      relation: d.relation || "CHILD",
      birthDate: d.birthDate || "",
      bloodType: d.bloodType || "",
      allergies: d.allergies || "",
      conditions: d.conditions || "",
      medications: d.medications || "",
      emergencyNotes: d.emergencyNotes || "",
    });
  };

  return (
    <>
      <SectionTitle
        title="ملفات أفراد العائلة والتابعين"
        detail="أضف الزوج/الزوجة والأبناء والوالدين مع بطاقة طوارئ QR مستقلة لكل فرد."
      />
      <div className="two-col">
        <section className="panel">
          <h2>أفراد العائلة ({numFmt.format(items.length)})</h2>
          {loading && <p role="status">جاري تحميل ملفات العائلة…</p>}
          {!loading && !items.length && (
            <p className="empty">لم تضف أي فرد من العائلة بعد.</p>
          )}
          {items.map((d) => (
            <div
              key={d.id}
              style={{
                border: "1px solid var(--line)",
                borderRadius: "10px",
                padding: "0.85rem",
                marginBottom: "0.75rem",
              }}
            >
              <div className="record" style={{ border: "none", padding: 0 }}>
                <div>
                  <strong>
                    {d.fullName} · {relationLabels[d.relation] || d.relation}
                  </strong>
                  <small>
                    {d.birthDate ? `تاريخ الميلاد: ${d.birthDate}` : ""}
                    {d.bloodType ? ` · فصيلة الدم: ${d.bloodType}` : ""}
                  </small>
                  {d.allergies && <small style={{ display: "block" }}>الحساسية: {d.allergies}</small>}
                  {d.conditions && <small style={{ display: "block" }}>الحالات: {d.conditions}</small>}
                  {d.medications && <small style={{ display: "block" }}>الأدوية: {d.medications}</small>}
                  {d.emergencyNotes && <small style={{ display: "block" }}>ملاحظات طوارئ: {d.emergencyNotes}</small>}
                </div>
                <div className="actions">
                  <button type="button" className="secondary" disabled={saving} onClick={() => startEdit(d)}>
                    تعديل
                  </button>
                  <button
                    type="button"
                    className="ghost danger"
                    disabled={saving}
                    onClick={() => {
                      if (!window.confirm(`حذف ملف ${d.fullName}؟`)) return;
                      run(async () => {
                        await api(`/me/dependents/${d.id}/delete`, { body: {} });
                        if (editing?.id === d.id) resetForm();
                        await load();
                      });
                    }}
                  >
                    حذف
                  </button>
                </div>
              </div>
              {d.emergencyActive && d.emergencyUrl && (
                <DependentQrPreview url={d.emergencyUrl} name={d.fullName} />
              )}
              <div className="actions" style={{ marginTop: "0.6rem" }}>
                <button
                  type="button"
                  className="secondary"
                  disabled={saving}
                  onClick={() =>
                    run(async () => {
                      await api(`/me/dependents/${d.id}/emergency`, {
                        body: { action: d.emergencyActive ? "rotate" : "publish" },
                      });
                      await load();
                    })
                  }
                >
                  {d.emergencyActive ? "تجديد QR الطوارئ" : "تفعيل بطاقة طوارئ QR"}
                </button>
                {d.emergencyActive && (
                  <button
                    type="button"
                    className="ghost danger"
                    disabled={saving}
                    onClick={() =>
                      run(async () => {
                        await api(`/me/dependents/${d.id}/emergency`, {
                          body: { action: "revoke" },
                        });
                        await load();
                      })
                    }
                  >
                    إيقاف بطاقة الطوارئ
                  </button>
                )}
              </div>
            </div>
          ))}
        </section>

        <section className="panel">
          <header className="section-head">
            <h2>{editing ? `تعديل ملف ${editing.fullName}` : "إضافة فرد من العائلة"}</h2>
            {editing && (
              <button type="button" className="ghost" onClick={resetForm}>
                إلغاء
              </button>
            )}
          </header>
          <form
            className="form"
            onSubmit={(event) => {
              event.preventDefault();
              const payload = {
                fullName: form.fullName.trim(),
                relation: form.relation,
                ...(form.birthDate ? { birthDate: form.birthDate } : {}),
                ...(form.bloodType.trim() ? { bloodType: form.bloodType.trim() } : {}),
                ...(form.allergies.trim() ? { allergies: form.allergies.trim() } : {}),
                ...(form.conditions.trim() ? { conditions: form.conditions.trim() } : {}),
                ...(form.medications.trim() ? { medications: form.medications.trim() } : {}),
                ...(form.emergencyNotes.trim() ? { emergencyNotes: form.emergencyNotes.trim() } : {}),
              };
              run(async () => {
                if (editing) {
                  await api(`/me/dependents/${editing.id}/edit`, { body: payload });
                } else {
                  await api("/me/dependents", { body: payload });
                }
                resetForm();
                await load();
              });
            }}
          >
            <label>
              الاسم الكامل
              <input
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                required
                minLength={2}
                maxLength={120}
              />
            </label>
            <div className="two-col">
              <label>
                صلة القرابة
                <select
                  value={form.relation}
                  onChange={(e) => setForm({ ...form, relation: e.target.value })}
                >
                  {Object.entries(relationLabels).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                تاريخ الميلاد (اختياري)
                <input
                  type="date"
                  value={form.birthDate}
                  onChange={(e) => setForm({ ...form, birthDate: e.target.value })}
                />
              </label>
            </div>
            <label>
              فصيلة الدم (اختياري)
              <select
                value={form.bloodType}
                onChange={(e) => setForm({ ...form, bloodType: e.target.value })}
              >
                <option value="">غير محدد</option>
                {["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((bt) => (
                  <option key={bt} value={bt}>
                    {bt}
                  </option>
                ))}
              </select>
            </label>
            <label>
              الحساسية (افصل بفاصلة)
              <input
                value={form.allergies}
                onChange={(e) => setForm({ ...form, allergies: e.target.value })}
                maxLength={400}
                placeholder="مثال: البنسلين، الفول السوداني"
              />
            </label>
            <label>
              الحالات المزمنة (افصل بفاصلة)
              <input
                value={form.conditions}
                onChange={(e) => setForm({ ...form, conditions: e.target.value })}
                maxLength={400}
              />
            </label>
            <label>
              الأدوية الحالية (افصل بفاصلة)
              <input
                value={form.medications}
                onChange={(e) => setForm({ ...form, medications: e.target.value })}
                maxLength={400}
              />
            </label>
            <label>
              ملاحظات الطوارئ / رقم للتواصل
              <textarea
                rows={2}
                value={form.emergencyNotes}
                onChange={(e) => setForm({ ...form, emergencyNotes: e.target.value })}
                maxLength={500}
              />
            </label>
            <button disabled={saving}>
              {editing ? "حفظ التعديلات" : "إضافة فرد للعائلة"}
            </button>
          </form>
        </section>
      </div>
    </>
  );
}

export function MedicalSummaryPrintModal({ api, onClose }) {
  const [report, setReport] = useState(null);
  const [err, setErr] = useState(null);

  useEffect(() => {
    api("/me/medical-summary-report")
      .then(setReport)
      .catch((e) => setErr(e?.message || "تعذّر تجهيز التقرير الطبي."));
  }, []);

  const renderSection = (arTitle, enTitle, rows) => (
    <section style={{ marginBottom: "1rem" }}>
      <h3
        style={{
          borderBottom: "2px solid #163569",
          paddingBottom: "0.25rem",
          color: "#163569",
          display: "flex",
          justifyContent: "space-between",
        }}
      >
        <span>{arTitle}</span>
        <span dir="ltr" style={{ fontSize: "0.85em", opacity: 0.75 }}>
          {enTitle}
        </span>
      </h3>
      {rows?.length ? (
        <ul style={{ margin: "0.4rem 0", paddingInlineStart: "1.2rem" }}>
          {rows.map((r) => {
            const detailText = Object.entries(r.details ?? {})
              .filter(([, v]) => v)
              .map(([k, v]) => `${k}: ${v}`)
              .join(" · ");
            return (
              <li key={r.id} style={{ marginBottom: "0.3rem" }}>
                <strong>{r.title}</strong>
                {detailText ? ` — ${detailText}` : ""}
                <small style={{ color: "#475569" }}>
                  {" "}
                  ({dateFmt(r.occurredOn ?? r.createdAt)})
                </small>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="muted" style={{ margin: "0.3rem 0" }}>
          لا توجد بيانات مسجلة / None recorded
        </p>
      )}
    </section>
  );

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(15, 23, 42, 0.55)",
        zIndex: 80,
        overflowY: "auto",
        padding: "1.5rem",
      }}
    >
      <article
        className="panel print-report"
        style={{ maxWidth: "820px", margin: "0 auto", background: "#fff" }}
      >
        <div className="actions no-print" style={{ justifyContent: "space-between", marginBottom: "1rem" }}>
          <button type="button" onClick={() => window.print()} disabled={!report}>
            طباعة / حفظ كملف PDF
          </button>
          <button type="button" className="ghost" onClick={onClose}>
            إغلاق
          </button>
        </div>
        {err && <p className="error">{err}</p>}
        {!report && !err && <p role="status">جاري تجهيز التقرير الطبي الشامل…</p>}
        {report && (
          <div>
            <header
              style={{
                borderBottom: "3px solid #163569",
                paddingBottom: "0.75rem",
                marginBottom: "1rem",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <div>
                <h1 style={{ margin: 0, color: "#163569", fontSize: "1.5rem" }}>
                  mediTrust · التقرير الطبي الشامل
                </h1>
                <small dir="ltr" style={{ color: "#475569" }}>
                  Comprehensive Medical Summary Report
                </small>
              </div>
              <div style={{ textAlign: "left" }}>
                <strong style={{ display: "block" }}>{report.patient?.name}</strong>
                <small dir="ltr">{report.patient?.email}</small>
                <small style={{ display: "block", color: "#475569" }}>
                  تاريخ الإصدار: {dateTimeFmt(report.generatedAt)}
                </small>
              </div>
            </header>
            {renderSection("الحساسية", "Allergies", report.allergies)}
            {renderSection("الحالات المرضية والتشخيصات", "Medical Conditions", report.conditions)}
            {renderSection("الأدوية الحالية", "Medications", report.medications)}
            {renderSection("نتائج التحاليل المخبرية", "Lab Results", report.labResults)}
            {report.dependents?.length > 0 && (
              <section style={{ marginTop: "1rem" }}>
                <h3 style={{ borderBottom: "2px solid #163569", color: "#163569" }}>
                  أفراد العائلة / Family Dependents
                </h3>
                <ul>
                  {report.dependents.map((d, idx) => (
                    <li key={idx}>
                      <strong>{d.fullName}</strong> ({relationLabels[d.relation] || d.relation})
                      {d.bloodType ? ` · Blood: ${d.bloodType}` : ""}
                      {d.allergies ? ` · الحساسية: ${d.allergies}` : ""}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
      </article>
    </div>
  );
}

export function AdminAnalyticsPage({ api }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);

  useEffect(() => {
    api("/operations/analytics")
      .then(setData)
      .catch((e) => setErr(e?.message || "تعذّر تحميل إحصائيات المنصة."));
  }, []);

  if (err) {
    return (
      <section className="panel">
        <SectionTitle title="إحصائيات المنصة" />
        <p className="error" role="alert">{err}</p>
      </section>
    );
  }
  if (!data) {
    return (
      <section className="panel">
        <p role="status">جاري تحميل إحصائيات المنصة…</p>
      </section>
    );
  }

  const t = data.totals ?? {};
  const days = data.last7Days ?? [];
  const maxBar = Math.max(1, ...days.map((d) => Math.max(d.documents, d.aiQuestions)));

  return (
    <>
      <SectionTitle
        title="إحصائيات المنصة والأداء"
        detail="متابعة شاملة للحسابات، الشركات، المستشفيات، الكول سنتر، المستندات، والذكاء الاصطناعي."
      />
      <div className="stat-grid" style={{ marginBottom: "1rem" }}>
        <Stat icon="◇" label="إجمالي المستخدمين" value={t.users ?? 0} detail="حسابات مسجّلة" />
        <Stat icon="▣" tone="blue" label="الشركات والمستشفيات" value={(t.activeCompanies ?? 0) + (t.hospitals ?? 0)} detail={`${numFmt.format(t.activeCompanies ?? 0)} شركة · ${numFmt.format(t.hospitals ?? 0)} مستشفى`} />
        <Stat icon="✚" tone="mint" label="الكول سنتر والأطباء" value={(t.callCenterAgents ?? 0) + (t.doctors ?? 0)} detail={`كول سنتر: ${numFmt.format(t.callCenterAgents ?? 0)} · أطباء: ${numFmt.format(t.doctors ?? 0)}`} />
        <Stat icon="▧" tone="blue" label="المستندات" value={t.totalDocuments ?? 0} detail={`فشل القراءة: ${numFmt.format(t.failedDocuments ?? 0)}`} />
        <Stat icon="✦" tone="amber" label="أسئلة الذكاء الاصطناعي" value={t.aiQuestionsTotal ?? 0} detail={`اليوم: ${numFmt.format(t.aiQuestionsToday ?? 0)}`} />
        <Stat icon="🎧" tone="rose" label="مستندات بانتظار المراجعة" value={t.documentsAwaitingReview ?? t.reviewsPending ?? 0} detail={`معتمدة: ${numFmt.format(t.reviewsVerified ?? 0)} · مراجعات مكتملة اليوم: ${numFmt.format(t.reviewsCompletedToday ?? 0)} · الدعم المفتوح: ${numFmt.format(t.openSupport ?? 0)}`} />
      </div>

      <div className="two-col">
        <section className="panel">
          <h2>نشاط آخر 7 أيام (المستندات مقابل أسئلة AI)</h2>
          <div style={{ display: "flex", gap: "1rem", marginBottom: "0.75rem", fontSize: "0.85rem" }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
              <span style={{ width: 12, height: 12, background: "#163569", display: "inline-block", borderRadius: 3 }} />
              المستندات
            </span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
              <span style={{ width: 12, height: 12, background: "#3b82f6", display: "inline-block", borderRadius: 3 }} />
              أسئلة AI
            </span>
          </div>
          <svg viewBox="0 0 460 175" style={{ width: "100%", height: "auto", maxHeight: "200px" }}>
            {days.map((d, idx) => {
              const xBase = 24 + idx * 62;
              const docH = (d.documents / maxBar) * 115;
              const aiH = (d.aiQuestions / maxBar) * 115;
              return (
                <g key={d.day}>
                  <rect x={xBase} y={140 - docH} width="18" height={Math.max(2, docH)} rx="3" fill="#163569">
                    <title>{`${formatIsoDay(d.day)}: ${d.documents} مستند`}</title>
                  </rect>
                  <rect x={xBase + 22} y={140 - aiH} width="18" height={Math.max(2, aiH)} rx="3" fill="#3b82f6">
                    <title>{`${formatIsoDay(d.day)}: ${d.aiQuestions} سؤال ذكاء اصطناعي`}</title>
                  </rect>
                  <text x={xBase + 20} y="160" textAnchor="middle" fontSize="10" fill="#475569">
                    {formatShortIsoDay(d.day)}
                  </text>
                </g>
              );
            })}
          </svg>
        </section>

        <section className="panel">
          <h2>استخدام موديلات الذكاء الاصطناعي وحالات المستندات</h2>
          <h3>أكثر الموديلات استخدامًا</h3>
          {data.aiByModel?.length ? (
            data.aiByModel.map((m) => (
              <div className="record" key={m.model}>
                <strong>{humanModelName(m.model)}</strong>
                <span className="badge active">{numFmt.format(m.count)}</span>
              </div>
            ))
          ) : (
            <p className="empty">لا توجد أسئلة ذكاء اصطناعي مسجلة بعد.</p>
          )}
          <h3 style={{ marginTop: "1rem" }}>توزيع حالات المستندات</h3>
          <div className="actions" style={{ flexWrap: "wrap" }}>
            {Object.entries(data.documentsByStatus ?? {}).map(([status, count]) => (
              <span key={status} className="badge">
                {docStatusLabels[status] || status}: {numFmt.format(count)}
              </span>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}
