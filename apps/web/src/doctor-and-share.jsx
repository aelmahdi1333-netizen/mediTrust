import React, { useEffect, useState } from "react";
import { SectionTitle } from "./workspace.jsx";
import { AiDraftPreview } from "./v2-pages.jsx";

const kindLabels = {
  PRESCRIPTION: "روشتة",
  LAB_REPORT: "تحليل / تقرير",
  ALLERGY: "حساسية",
  CONDITION: "حالة / تشخيص",
  MEDICATION: "دواء",
  LAB_RESULT: "نتيجة تحليل",
};

const entryDetailKeys = {
  MEDICATION: [
    ["strength", "التركيز"],
    ["dose", "الجرعة"],
    ["frequency", "التكرار"],
    ["duration", "المدة"],
    ["note", "ملاحظات"],
  ],
  LAB_RESULT: [
    ["value", "القيمة"],
    ["unit", "الوحدة"],
    ["range", "المدى المرجعي"],
    ["note", "ملاحظات"],
  ],
  CONDITION: [["note", "ملاحظات التشخيص"]],
  ALLERGY: [["note", "ملاحظات الحساسية"]],
};

const processingLabels = {
  manual: "إدخال / مراجعة يدوية",
  local: "موديل محلي على الخادم",
  openai: "OpenAI (ChatGPT)",
  claude: "Claude (Anthropic)",
  gemini: "Google Gemini",
};

const formatDate = (v) => {
  if (!v) return "—";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
};

export function ShareDocumentPanel({ api, doc, onClose, onSent }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState(null);
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      setSearching(true);
      api(`/me/users/search?${new URLSearchParams({ q: trimmed })}`)
        .then((rows) => {
          if (active) setResults(rows ?? []);
        })
        .catch(() => {
          if (active) setResults([]);
        })
        .finally(() => {
          if (active) setSearching(false);
        });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [api, query]);

  async function submit(event) {
    event.preventDefault();
    if (!selected || sending) return;
    setSending(true);
    setError(null);
    try {
      await api(`/me/documents/${doc.id}/share`, {
        body: {
          recipientUserId: selected.id,
          ...(note.trim() ? { note: note.trim() } : {}),
        },
      });
      onSent?.();
      onClose();
    } catch (err) {
      setError(err?.message || "تعذّر إرسال المستند.");
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="panel" style={{ marginBottom: "1rem" }}>
      <header className="section-head">
        <h2>إرسال {kindLabels[doc.kind] || "المستند"} لمستخدم آخر</h2>
        <button type="button" className="ghost" onClick={onClose}>
          إغلاق
        </button>
      </header>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <form className="form" onSubmit={submit}>
        <label>
          ابحث عن المستخدم بالاسم أو البريد
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelected(null);
            }}
            placeholder="اكتب حرفين على الأقل من الاسم…"
            maxLength={120}
          />
        </label>
        {searching && <small className="muted">جاري البحث…</small>}
        {results.length > 0 && !selected && (
          <div style={{ display: "grid", gap: "0.4rem" }}>
            {results.map((u) => (
              <button
                type="button"
                key={u.id}
                className="secondary"
                style={{ justifyContent: "space-between" }}
                onClick={() => setSelected(u)}
              >
                <span>
                  {u.displayName}
                  {u.isDoctor
                    ? ` · طبيب${u.hospitalName ? ` (${u.hospitalName})` : ""}`
                    : ""}
                </span>
                <small dir="ltr">{u.emailHint}</small>
              </button>
            ))}
          </div>
        )}
        {query.trim().length >= 2 && !searching && !results.length && !selected && (
          <small className="muted">لا يوجد مستخدم مطابق لهذا الاسم.</small>
        )}
        {selected && (
          <div className="record">
            <div>
              <strong>المستلم المختار: {selected.displayName}</strong>
              <small dir="ltr">{selected.emailHint}</small>
            </div>
            <button
              type="button"
              className="ghost"
              onClick={() => setSelected(null)}
            >
              تغيير
            </button>
          </div>
        )}
        <label>
          ملاحظة مع التقرير (اختياري)
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            placeholder="مثال: نتيجة تحليل اليوم للمراجعة"
          />
        </label>
        <button disabled={!selected || sending}>
          {sending ? "جاري الإرسال…" : "إرسال المستند"}
        </button>
      </form>
    </section>
  );
}

export function SharedDocumentsPanel({ api, shared, run, saving, onChanged }) {
  const received = shared?.received ?? [];
  const sent = shared?.sent ?? [];
  if (!received.length && !sent.length) return null;
  return (
    <section className="panel">
      <h2>المستندات المشتركة</h2>
      {received.length > 0 && (
        <>
          <h3>واردة إليك</h3>
          {received.map((item) => (
            <div className="record" key={item.id}>
              <div>
                <strong>
                  {kindLabels[item.kind] || item.title} · من {item.senderName}
                </strong>
                <small>
                  {formatDate(item.createdAt)}
                  {item.note ? ` · ${item.note}` : ""}
                  {item.acceptedAt ? " · تمت الإضافة لتقاريرك" : ""}
                </small>
              </div>
              <div className="actions">
                <a
                  className="quiet"
                  href={`/v1/me/shared-documents/${item.id}/image`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {item.mimeType === "application/pdf" ? "ملف PDF" : "الصورة"}
                </a>
                {!item.acceptedAt && (
                  <button
                    className="secondary"
                    disabled={saving}
                    onClick={() =>
                      run(async () => {
                        await api(`/me/shared-documents/${item.id}/accept`, {
                          body: {},
                        });
                        await onChanged?.();
                      })
                    }
                  >
                    إضافة لتقاريري
                  </button>
                )}
                <button
                  className="ghost danger"
                  disabled={saving}
                  onClick={() => {
                    if (!window.confirm("حذف هذا المستند المشترك؟")) return;
                    run(async () => {
                      await api(`/me/shared-documents/${item.id}/delete`, {
                        body: {},
                      });
                      await onChanged?.();
                    });
                  }}
                >
                  حذف
                </button>
              </div>
            </div>
          ))}
        </>
      )}
      {sent.length > 0 && (
        <>
          <h3>أرسلتها لمستخدمين</h3>
          {sent.map((item) => (
            <div className="record" key={item.id}>
              <div>
                <strong>
                  {kindLabels[item.kind] || item.title} · إلى {item.recipientName}
                </strong>
                <small>
                  {formatDate(item.createdAt)}
                  {item.note ? ` · ${item.note}` : ""}
                  {item.acceptedAt ? " · تم الاستلام" : " · قيد الانتظار"}
                </small>
              </div>
              <div className="actions">
                <a
                  className="quiet"
                  href={`/v1/me/shared-documents/${item.id}/image`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {item.mimeType === "application/pdf" ? "ملف PDF" : "الصورة"}
                </a>
                <button
                  className="ghost danger"
                  disabled={saving}
                  onClick={() => {
                    if (!window.confirm("حذف سجل الإرسال؟")) return;
                    run(async () => {
                      await api(`/me/shared-documents/${item.id}/delete`, {
                        body: {},
                      });
                      await onChanged?.();
                    });
                  }}
                >
                  حذف
                </button>
              </div>
            </div>
          ))}
        </>
      )}
    </section>
  );
}

export function DoctorWorkspace({ api, run, saving }) {
  const [workspace, setWorkspace] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [companyId, setCompanyId] = useState("");
  const [query, setQuery] = useState("");
  const [patients, setPatients] = useState([]);
  const [searching, setSearching] = useState(false);
  const [patient, setPatient] = useState(null);
  const [uploadKind, setUploadKind] = useState("LAB_REPORT");
  const [provider, setProvider] = useState("manual");
  const [providerInitialized, setProviderInitialized] = useState(false);
  const [consent, setConsent] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [entryKind, setEntryKind] = useState("MEDICATION");
  const [clinicCode, setClinicCode] = useState("");
  const [clinicLoading, setClinicLoading] = useState(false);
  const [clinicSummary, setClinicSummary] = useState(null);
  const [clinicErr, setClinicErr] = useState(null);
  const [checkDrug, setCheckDrug] = useState("");
  const [checkDose, setCheckDose] = useState("");
  const [checkingDrug, setCheckingDrug] = useState(false);
  const [drugResult, setDrugResult] = useState(null);
  const [drugErr, setDrugErr] = useState(null);
  const [reviewQueue, setReviewQueue] = useState([]);
  const [replyById, setReplyById] = useState({});

  const reload = async () => {
    try {
      const [data, queue] = await Promise.all([
        api("/doctor/workspace"),
        api("/doctor/review-requests").catch(() => []),
      ]);
      setWorkspace(data);
      setReviewQueue(queue ?? []);
      setLoadError(null);
      if (!companyId && data.memberships?.length) {
        setCompanyId(data.memberships[0].companyId);
      }
      if (!providerInitialized && data.providers?.length) {
        const nextDefault =
          data.defaultProvider && data.providers.includes(data.defaultProvider)
            ? data.defaultProvider
            : (data.providers.find((p) => p !== "manual") ?? "manual");
        setProvider(nextDefault);
        setConsent(false);
        setProviderInitialized(true);
      }
    } catch (err) {
      setLoadError(err?.message || "بوابة الطبيب متاحة فقط لحسابات الأطباء المفعّلين.");
    }
  };

  useEffect(() => {
    reload();
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setPatients([]);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      setSearching(true);
      api(`/doctor/patients/search?${new URLSearchParams({ q: trimmed })}`)
        .then((rows) => {
          if (active) setPatients(rows ?? []);
        })
        .catch(() => {
          if (active) setPatients([]);
        })
        .finally(() => {
          if (active) setSearching(false);
        });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [api, query]);

  if (loadError) {
    return (
      <section className="panel">
        <SectionTitle title="بوابة الطبيب / المستشفى" />
        <p className="error" role="alert">
          {loadError}
        </p>
      </section>
    );
  }
  if (!workspace) {
    return (
      <section className="panel">
        <p role="status">جاري تحميل بوابة الطبيب…</p>
      </section>
    );
  }

  const providers = workspace.providers ?? ["manual"];
  const external =
    provider === "openai" || provider === "claude" || provider === "gemini";

  return (
    <>
      <SectionTitle
        title="بوابة الطبيب والمستشفى"
        detail="ابحث عن المريض بالاسم أو البريد أو افتح ملخصه المؤقت بكود QR العيادة وأضف له التقرير أو الروشتة مباشرة."
      />
      <section className="panel" style={{ marginBottom: "1rem" }}>
        <h2>فتح ملف المريض عبر بطاقة QR الثابتة</h2>
        <form
          className="filter-form"
          onSubmit={async (event) => {
            event.preventDefault();
            if (!clinicCode.trim() || clinicLoading) return;
            setClinicLoading(true);
            setClinicErr(null);
            try {
              const res = await api("/doctor/clinic-qr/open", {
                body: { token: clinicCode.trim() },
              });
              setClinicSummary(res);
              if (res?.patient) {
                setPatient(res.patient);
                setDrugResult(null);
              }
              setClinicCode("");
            } catch (err) {
              setClinicErr(err?.message || "كود العيادة غير صالح أو تم إيقافه.");
            } finally {
              setClinicLoading(false);
            }
          }}
        >
          <label style={{ flex: 1 }}>
            أدخل كود QR الثابت من المريض (أو امسحه بقارئ QR)
            <input
              value={clinicCode}
              onChange={(e) => setClinicCode(e.target.value)}
              dir="ltr"
              placeholder="meditrust-clinic:..."
              maxLength={120}
            />
          </label>
          <button disabled={clinicLoading || clinicCode.trim().length < 20}>
            {clinicLoading ? "جاري الفتح…" : "فتح ملخص المريض"}
          </button>
        </form>
        {clinicErr && <p className="error" role="alert">{clinicErr}</p>}
        {clinicSummary && (
          <div style={{ marginTop: "0.75rem", padding: "0.75rem", borderRadius: "10px", background: "#f0f5fc", border: "1px solid var(--line)" }}>
            <div className="section-head" style={{ marginBottom: "0.4rem" }}>
              <strong>
                ملخص المريض: {clinicSummary.patient?.displayName || clinicSummary.patient?.email}
              </strong>
              <button type="button" className="ghost" onClick={() => setClinicSummary(null)}>
                إخفاء الملخص
              </button>
            </div>
            <div className="two-col" style={{ gap: "0.6rem" }}>
              <div>
                <small style={{ fontWeight: 700, color: "#991b1b" }}>الحساسية:</small>{" "}
                <small>
                  {clinicSummary.summary?.allergies?.length
                    ? clinicSummary.summary.allergies.map((a) => a.title).join("، ")
                    : "لا يوجد"}
                </small>
              </div>
              <div>
                <small style={{ fontWeight: 700, color: "#163569" }}>الحالات المزمنة:</small>{" "}
                <small>
                  {clinicSummary.summary?.conditions?.length
                    ? clinicSummary.summary.conditions.map((c) => c.title).join("، ")
                    : "لا يوجد"}
                </small>
              </div>
              <div>
                <small style={{ fontWeight: 700, color: "#163569" }}>الأدوية الحالية:</small>{" "}
                <small>
                  {clinicSummary.summary?.medications?.length
                    ? clinicSummary.summary.medications.map((m) => m.title).join("، ")
                    : "لا يوجد"}
                </small>
              </div>
              <div>
                <small style={{ fontWeight: 700, color: "#163569" }}>آخر التحاليل:</small>{" "}
                <small>
                  {clinicSummary.summary?.recentLabs?.length
                    ? clinicSummary.summary.recentLabs
                        .slice(0, 6)
                        .map((l) => `${l.title}${l.details?.value ? ` (${l.details.value} ${l.details.unit || ""})` : ""}`)
                        .join("، ")
                    : "لا يوجد"}
                </small>
              </div>
            </div>
          </div>
        )}
      </section>
      <section className="panel" style={{ marginBottom: "1rem" }}>
        <h2>1. اختر المستشفى والمريض</h2>
        <div className="two-col">
          <label>
            المستشفى / الجهة
            <select
              value={companyId}
              onChange={(e) => setCompanyId(e.target.value)}
            >
              {workspace.memberships.map((m) => (
                <option key={m.companyId} value={m.companyId}>
                  {m.companyName} ({m.companyType === "HOSPITAL" ? "مستشفى" : "شركة"})
                </option>
              ))}
            </select>
          </label>
          <label>
            ابحث عن المريض (بالاسم أو البريد)
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPatient(null);
              }}
              placeholder="اكتب اسم المريض أو بريده…"
              maxLength={120}
            />
          </label>
        </div>
        {searching && <small className="muted">جاري البحث عن المرضى…</small>}
        {patients.length > 0 && !patient && (
          <div style={{ display: "grid", gap: "0.4rem", marginTop: "0.75rem" }}>
            {patients.map((p) => (
              <button
                type="button"
                key={p.id}
                className="secondary"
                style={{ justifyContent: "space-between" }}
                onClick={() => setPatient(p)}
              >
                <span>{p.displayName || p.email}</span>
                <small dir="ltr">{p.email}</small>
              </button>
            ))}
          </div>
        )}
        {patient && (
          <div className="record" style={{ marginTop: "0.75rem" }}>
            <div>
              <strong>المريض المحدد: {patient.displayName || patient.email}</strong>
              <small dir="ltr">{patient.email}</small>
            </div>
            <button
              type="button"
              className="ghost"
              onClick={() => setPatient(null)}
            >
              تغيير المريض
            </button>
          </div>
        )}
      </section>

      {patient && (
        <div className="two-col" style={{ marginBottom: "1rem" }}>
          <section className="panel">
            <h2>2. رفع صورة تقرير أو روشتة للمريض</h2>
            <form
              className="form"
              onSubmit={(event) => {
                event.preventDefault();
                setUploadError("");
                if (!patient?.id) {
                  setUploadError("يرجى اختيار المريض أولاً.");
                  return;
                }
                const form = event.currentTarget;
                const data = new FormData(form);
                const file = data.get("image");
                if (!file || typeof file === "string" || !file.size) {
                  setUploadError("يرجى إرفاق صورة أو ملف PDF للتقرير أولاً.");
                  return;
                }
                if (external && !consent) {
                  setUploadError("يجب الموافقة على إرسال المستند للمعالجة الخارجية التلقائية لاستخراج البيانات قبل الإرسال.");
                  return;
                }
                const params = new URLSearchParams({
                  companyId,
                  kind: uploadKind,
                  provider,
                });
                if (external && consent) params.set("consent", "1");
                if (String(data.get("title") || "").trim()) {
                  params.set("title", String(data.get("title")).trim());
                }
                if (String(data.get("note") || "").trim()) {
                  params.set("note", String(data.get("note")).trim());
                }
                run(async () => {
                  await api(
                    `/doctor/patients/${patient.id}/documents?${params}`,
                    { body: file, type: file.type },
                  );
                  form.reset();
                  setUploadError("");
                  const nextDefault =
                    workspace.defaultProvider && providers.includes(workspace.defaultProvider)
                      ? workspace.defaultProvider
                      : "manual";
                  setProvider(nextDefault);
                  setConsent(false);
                  await reload();
                });
              }}
            >
              <label>
                نوع المستند
                <select
                  value={uploadKind}
                  onChange={(e) => setUploadKind(e.target.value)}
                >
                  <option value="LAB_REPORT">تقرير / تحليل</option>
                  <option value="PRESCRIPTION">روشتة طبية</option>
                </select>
              </label>
              <label>
                عنوان التقرير (اختياري)
                <input
                  name="title"
                  maxLength={180}
                  placeholder="مثال: تحليل صورة دم كاملة CBC"
                />
              </label>
              <label>
                طريقة القراءة
                <select
                  value={provider}
                  onChange={(e) => {
                    const next = e.target.value;
                    setProvider(next);
                    setConsent(false);
                  }}
                >
                  {providers.map((p) => (
                    <option key={p} value={p}>
                      {processingLabels[p] || p}
                    </option>
                  ))}
                </select>
              </label>
              {external && (
                <label className="check">
                  <input
                    type="checkbox"
                    checked={consent}
                    onChange={(e) => {
                      setConsent(e.target.checked);
                      if (e.target.checked) setUploadError("");
                    }}
                  />{" "}
                  أوافق على إرسال المستند للمعالجة الخارجية التلقائية لاستخراج البيانات.
                </label>
              )}
              <label>
                ملاحظة للطبيب / المريض (اختياري)
                <input name="note" maxLength={500} placeholder="مثال: مراجعة بعد أسبوع" />
              </label>
              <label className="upload-label">
                صورة أو ملف PDF للتقرير أو الروشتة
                <input
                  name="image"
                  type="file"
                  required
                  accept="image/jpeg,image/png,application/pdf"
                />
                <small>JPG أو PNG أو PDF · لحد 10 ميجابايت</small>
              </label>
              {uploadError && (
                <p className="error" role="alert" style={{ margin: 0 }}>
                  {uploadError}
                </p>
              )}
              <button disabled={saving}>
                إرسال التقرير لحساب المريض
              </button>
            </form>
          </section>

          <section className="panel">
            <h2>أو: إدخال تقرير / دواء يدويًا للمريض</h2>
            <form
              className="form"
              onSubmit={(event) => {
                event.preventDefault();
                const form = event.currentTarget;
                const data = new FormData(form);
                const keys = entryDetailKeys[entryKind] ?? [];
                const details = Object.fromEntries(
                  keys.map(([k]) => [k, String(data.get(k) || "").trim() || null]),
                );
                run(async () => {
                  await api(`/doctor/patients/${patient.id}/entries`, {
                    body: {
                      companyId,
                      kind: entryKind,
                      title: String(data.get("title") || "").trim(),
                      details,
                      occurredOn: String(data.get("occurredOn") || "") || undefined,
                    },
                  });
                  form.reset();
                  await reload();
                });
              }}
            >
              <label>
                نوع البند الطبي
                <select
                  value={entryKind}
                  onChange={(e) => setEntryKind(e.target.value)}
                >
                  <option value="MEDICATION">دواء / روشتة</option>
                  <option value="LAB_RESULT">نتيجة تحليل</option>
                  <option value="CONDITION">تشخيص / حالة مرضية</option>
                  <option value="ALLERGY">حساسية</option>
                </select>
              </label>
              <label>
                العنوان / اسم الدواء أو التحليل
                <input
                  name="title"
                  required
                  maxLength={180}
                  placeholder="مثال: Suprax 100mg أو Hemoglobin"
                />
              </label>
              <div className="fields">
                {(entryDetailKeys[entryKind] ?? []).map(([k, lbl]) => (
                  <label key={k}>
                    {lbl}
                    <input name={k} maxLength={400} />
                  </label>
                ))}
              </div>
              <label>
                التاريخ (اختياري)
                <input name="occurredOn" type="date" />
              </label>
              <button disabled={saving}>حفظ في سجل المريض</button>
            </form>
          </section>
        </div>
      )}

      {patient && (
        <section className="panel" style={{ marginBottom: "1rem" }}>
          <h2>⚠ فحص تعارض دواء مع سجل المريض قبل الوصف</h2>
          <form
            className="filter-form"
            onSubmit={async (event) => {
              event.preventDefault();
              if (checkingDrug) return;
              setCheckingDrug(true);
              setDrugErr(null);
              try {
                const res = await api(`/doctor/patients/${patient.id}/drug-interactions`, {
                  body: {
                    ...(checkDrug.trim() ? { candidateDrug: checkDrug.trim() } : {}),
                    ...(checkDose.trim() ? { candidateDose: checkDose.trim() } : {}),
                  },
                });
                setDrugResult(res);
              } catch (err) {
                setDrugErr(err?.message || "تعذّر فحص التعارض الدوائي.");
              } finally {
                setCheckingDrug(false);
              }
            }}
          >
            <label style={{ flex: 1 }}>
              الدواء المرشّح للوصف (اختياري)
              <input
                value={checkDrug}
                onChange={(e) => setCheckDrug(e.target.value)}
                maxLength={180}
                placeholder="مثال: Augmentin أو Warfarin"
              />
            </label>
            <label>
              الجرعة
              <input
                value={checkDose}
                onChange={(e) => setCheckDose(e.target.value)}
                maxLength={120}
                placeholder="1g مرتين يوميًا"
              />
            </label>
            <button disabled={checkingDrug}>
              {checkingDrug ? "جاري الفحص…" : "فحص التعارض"}
            </button>
          </form>
          {drugErr && <p className="error" role="alert">{drugErr}</p>}
          {drugResult && (
            <div style={{ marginTop: "0.75rem" }}>
              <p style={{ fontWeight: 600 }}>{drugResult.summary}</p>
              {drugResult.warnings?.map((w, idx) => (
                <div
                  key={idx}
                  style={{
                    background: w.severity === "HIGH" ? "#f0f7ff" : "#e0f2fe",
                    borderRight: `4px solid ${w.severity === "HIGH" ? "#163569" : "#0369a1"}`,
                    borderRadius: "8px",
                    padding: "0.6rem 0.8rem",
                    marginBottom: "0.45rem",
                  }}
                >
                  <strong>{w.title}</strong>
                  <p style={{ margin: "0.25rem 0" }}>{w.detail}</p>
                  {w.recommendation && <small>{w.recommendation}</small>}
                </div>
              ))}
              <small className="muted">{drugResult.disclaimer}</small>
            </div>
          )}
        </section>
      )}

      <section className="panel" style={{ marginBottom: "1rem" }}>
        <h2>طلبات المراجعة الاختيارية الواردة من العملاء ({reviewQueue.length})</h2>
        <p className="muted">
          عملاء اختاروا مراجعة روشتاتهم أو تحاليلهم مع طبيب كخيار إضافي أو محوّلين من الكول سنتر.
        </p>
        {!reviewQueue.length && (
          <p className="empty">لا توجد طلبات مراجعة اختيارية واردة حاليًا.</p>
        )}
        {reviewQueue.map((r) => (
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
                  العميل: {r.patient?.user?.displayName || r.patient?.user?.email} · {formatDate(r.createdAt)}
                </small>
                {r.patientNotes && <small style={{ display: "block" }}>ملاحظة العميل: {r.patientNotes}</small>}
              </div>
              <div className="actions">
                {r.documentId && (
                  <a
                    className="quiet"
                    href={`/v1/doctor/review-requests/${r.id}/document`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {r.document?.mimeType === "application/pdf" ? "ملف PDF ↗" : "عرض الروشتة ↗"}
                  </a>
                )}
                <span className={`badge ${r.status === "VERIFIED" ? "active" : ""}`}>
                  {r.status}
                </span>
              </div>
            </div>
            <AiDraftPreview doc={r.document} />
            {r.reviewerNote && (
              <small style={{ display: "block", marginTop: "0.45rem", color: "#163569" }}>
                آخر رد مسجّل: {r.reviewerNote}
              </small>
            )}
            <div className="actions" style={{ marginTop: "0.6rem", alignItems: "center" }}>
              <input
                style={{ flex: 1, minWidth: "200px" }}
                placeholder="اكتب رأيك الطبي وملاحظاتك للعميل…"
                value={replyById[r.id] ?? ""}
                onChange={(e) => setReplyById((p) => ({ ...p, [r.id]: e.target.value }))}
                maxLength={1000}
              />
              <button
                type="button"
                disabled={saving || !(replyById[r.id]?.trim()?.length >= 2)}
                onClick={() =>
                  run(async () => {
                    await api(`/doctor/review-requests/${r.id}/respond`, {
                      body: { status: "VERIFIED", reviewerNote: replyById[r.id].trim() },
                    });
                    setReplyById((p) => ({ ...p, [r.id]: "" }));
                    await reload();
                  })
                }
              >
                إرسال الرأي الطبي ✓
              </button>
              <button
                type="button"
                className="secondary"
                disabled={saving || !(replyById[r.id]?.trim()?.length >= 2)}
                onClick={() =>
                  run(async () => {
                    await api(`/doctor/review-requests/${r.id}/respond`, {
                      body: { status: "NEEDS_CLARIFICATION", reviewerNote: replyById[r.id].trim() },
                    });
                    setReplyById((p) => ({ ...p, [r.id]: "" }));
                    await reload();
                  })
                }
              >
                طلب توضيح
              </button>
            </div>
          </div>
        ))}
      </section>

      <section className="panel">
        <h2>آخر التقارير المضافة للمرضى</h2>
        {!workspace.submissions?.length && (
          <p className="muted">لم تضف أي تقارير للمرضى بعد.</p>
        )}
        {workspace.submissions?.map((s) => (
          <div className="record" key={s.id}>
            <div>
              <strong>
                {s.title} ({kindLabels[s.kind] || s.kind})
              </strong>
              <small>
                المريض: {s.patient?.displayName || s.patient?.email} ·{" "}
                {s.company?.name} · {formatDate(s.createdAt)}
                {s.note ? ` · ${s.note}` : ""}
              </small>
            </div>
            <span className="badge active">
              {s.documentId ? "مستند مرفوع" : "بند طبي"}
            </span>
          </div>
        ))}
      </section>
    </>
  );
}
