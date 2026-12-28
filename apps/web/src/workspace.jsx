import React, { useState } from "react";

const number = new Intl.NumberFormat("ar-EG-u-nu-latn");
const minute = {
  format(d) {
    if (!d || Number.isNaN(d.getTime())) return "—";
    const dd = String(d.getDate()).padStart(2, "0");
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const yyyy = d.getFullYear();
    const hh = String(d.getHours()).padStart(2, "0");
    const min = String(d.getMinutes()).padStart(2, "0");
    return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
  },
};
const fullDate = {
  format(d) {
    if (!d || Number.isNaN(d.getTime())) return "—";
    const dd = String(d.getDate()).padStart(2, "0");
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const yyyy = d.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  },
};
export const actionNames = {
  "medical.entry.created": "إضافة بند للسجل الطبي",
  "medical.entry.edited": "تعديل بند في السجل الطبي",
  "medical.entry.archived": "أرشفة بند من السجل الطبي",
  "medical.entry.restored": "استعادة بند من الأرشيف",
  "medical.timeline.exported": "تنزيل نسخة من السجل الطبي",
  "medical.document.created": "رفع مستند جديد",
  "medical.document.read": "عرض مستند طبي",
  "medical.document.read.call_center": "عرض مستند طبي (الكول سنتر)",
  "medical.document.read.doctor": "عرض مستند طبي (الطبيب)",
  "medical.document.read.share": "عرض مستند طبي (مشاركة)",
  "medical.document.reprocessed": "تغيير طريقة مراجعة مستند",
  "medical.document.approved": "اعتماد نتيجة المراجعة",
  "medical.document.rejected": "رفض مسودة المستند",
  "medical.document.deleted": "حذف مستند",
  "medical.document.shared": "إرسال مستند لمستخدم",
  "medical.document.shared_accepted": "قبول مستند مشترك",
  "doctor.document.added": "إضافة تقرير من طبيب المستشفى",
  "doctor.entry.added": "إضافة بند طبي من طبيب المستشفى",
  "doctor.clinic_qr.opened": "فتح ملخص مريض عبر QR العيادة",
  "medical.clinic_qr.created": "إنشاء بطاقة QR ثابتة للعيادة",
  "medical.clinic_qr.rotated": "استبدال بطاقة QR الثابتة للعيادة",
  "review.submitted": "إرسال روشتة للمراجعة (الكول سنتر / الطبيب)",
  "review.call_center.updated": "تحديث مراجعة الكول سنتر",
  "review.doctor.responded": "رد الطبيب على مراجعة اختيارية",
  "medical.emergency.published": "نشر ملخص الطوارئ",
  "medical.emergency.rotated": "استبدال رابط الطوارئ",
  "medical.emergency.revoked": "إيقاف مشاركة الطوارئ",
  "medical.emergency.scanned": "فتح ملخص الطوارئ عبر البطاقة",
  "medical.task.created": "إضافة متابعة جديدة",
  "medical.task.completed": "إكمال متابعة",
  "medical.task.reopened": "إعادة فتح متابعة",
  "medical.ai.question": "سؤال للذكاء الاصطناعي",
  "medical.appointment.created": "حجز موعد جديد",
  "medical.appointment.rescheduled": "تعديل موعد",
  "medical.appointment.cancelled": "إلغاء موعد",
  "company.activated": "تفعيل الشركة",
  "company.created": "إنشاء شركة من الإدارة",
  "company.settings.updated": "تحديث إعدادات بوابة الشركة",
  "company.join_code.rotated": "تجديد كود تسجيل الشركة",
  "invitation.created": "إنشاء دعوة",
  "invitation.revoked": "إلغاء دعوة",
  "invitation.accepted": "قبول دعوة",
  "membership.created": "إضافة عضو للشركة",
  "membership.ended": "إنهاء عضوية",
  "company.requested": "طلب تسجيل شركة",
  "platform.account.created": "إنشاء حساب فرد",
  "platform.account.activated": "تفعيل حساب ضيف وربطه بشركة",
  "guest.registered": "تسجيل حساب ضيف جديد (Gmail)",
  "platform.account.disabled": "إيقاف حساب",
  "platform.account.enabled": "إعادة تفعيل حساب",
  "platform.account.role_changed": "تغيير صلاحية حساب",
  "platform.account.limit_changed": "تعديل الحد اليومي للحساب",
  "platform.policy.updated": "تحديث الحد اليومي الافتراضي للمستندات",
  "platform.model.created": "إضافة موديل ذكاء اصطناعي",
  "platform.model.updated": "تحديث حالة موديل",
  "platform.model.deleted": "حذف موديل",
  "support.status.changed": "تحديث حالة طلب دعم",
};

const accountNavigation = [["account", "◇", "حسابي والأمان"], ["support", "✉", "الدعم"]];
const taskNames = {
  APPOINTMENT: "موعد",
  FOLLOW_UP: "متابعة",
  DOCUMENT: "مستند مطلوب",
  OTHER: "مهمة شخصية",
};

const navigation = {
  individual: [
    ["overview", "◈", "نظرة عامة"],
    ["providers", "✚", "المستشفيات والعيادات"],
    ["specialties", "▦", "التخصصات"],
    ["doctors", "◎", "الأطباء"],
    ["appointments", "◷", "المواعيد"],
    ["timeline", "▤", "السجل الطبي"],
    ["documents", "▧", "مركز المستندات"],
    ["reviews", "◎", "مراجعة الكول سنتر والطبيب"],
    ["trends", "∿", "تحليل النتائج والتعارضات"],
    ["dependents", "◎", "ملفات العائلة"],
    ["tasks", "◷", "المواعيد والمتابعات"],
    ["emergency", "✚", "بطاقة الطوارئ والعيادة"],
    ["membership", "◇", "عضوية الشركة"],
    ["activity", "≋", "سجل النشاط"],
    ...accountNavigation,
  ],
  company: [
    ["overview", "◈", "نظرة عامة"],
    ["call-center", "◎", "بوابة الكول سنتر"],
    ["members", "◇", "دليل الأعضاء"],
    ["invitations", "✉", "الدعوات"],
    ["settings", "⚙", "إعدادات الشركة"],
    ["membership", "▣", "طلبات التسجيل"],
    ...accountNavigation,
  ],
  callcenter: [
    ["overview", "◎", "مراجعات الكول سنتر"],
    ...accountNavigation,
  ],
  operations: [
    ["overview", "◈", "إدارة الشركات"],
    ["platform-analytics", "▦", "إحصائيات المنصة"],
    ["platform-call-center", "◎", "مراجعات الكول سنتر"],
    ["platform-accounts", "◇", "إدارة الحسابات"],
    ["platform-models", "⚙", "إدارة نماذج الذكاء الاصطناعي"],
    ["platform-support", "✉", "طلبات الدعم"],
    ["platform-activity", "≋", "سجل المنصة"],
    ...accountNavigation,
  ],
  doctor: [
    ["overview", "✚", "بوابة الطبيب والمستشفى"],
    ...accountNavigation,
  ],
};

export function WorkspaceShell({
  mode,
  page,
  navigate,
  user,
  onLogout,
  onUpload,
  onSearch,
  alerts,
  topRight,
  children,
}) {
  const [moreOpen, setMoreOpen] = useState(false);
  const company = mode === "individual" ? user.membership?.company : undefined;
  const navItems = (navigation[mode] ?? navigation.individual).filter(
    ([id]) => (id !== "platform-call-center" && id !== "call-center") || user.callCenterMemberships?.length > 0,
  );
  const primaryNav = navItems.slice(0, 4);
  const overflowNav = navItems.slice(4);
  const title =
    navItems.find(([id]) => id === page)?.[2] ?? navItems[0][2];
  const space = {
    individual: "مساحة الفرد",
    company: "مساحة الشركة",
    callcenter: "بوابة الكول سنتر",
    operations: "إدارة المنصة",
    doctor: "بوابة الطبيب والمستشفى",
  }[mode];
  const goTo = (id) => {
    setMoreOpen(false);
    navigate(id);
  };
  return (
    <div className="portal-frame">
      <aside className="portal-sidebar">
        <button
          type="button"
          className="portal-brand"
          onClick={() => navigate("overview")}
          aria-label="mediTrust، نظرة عامة"
        >
          <span className="portal-mark" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M12 3.5V20.5" stroke="#0284C7" strokeWidth="2.2" strokeLinecap="round" />
              <circle cx="12" cy="6" r="2.5" fill="#0B1F3A" stroke="#0284C7" strokeWidth="1.6" />
              <circle cx="12" cy="12" r="2.5" fill="#0284C7" />
              <circle cx="12" cy="18" r="2.5" fill="#0B1F3A" stroke="#0284C7" strokeWidth="1.6" />
            </svg>
          </span>
          <span>
            <strong>mediTrust</strong>
            <small>البوابة الطبية</small>
          </span>
        </button>
        <div className="portal-space">
          <span
            className="portal-space-dot"
            style={
              company?.accentColor
                ? { backgroundColor: company.accentColor }
                : undefined
            }
          />
          <div>
            <strong>{company?.portalLabel || company?.name || space}</strong>
            <small>{company ? space : user.isGuest ? "حساب ضيف · بانتظار التفعيل" : "حسابك في البوابة"}</small>
            {user.platformRole === "OPERATOR" && mode !== "operations" && (
              <a className="quiet" href="/?workspace=operations" style={{ display: "block" }}>فتح لوحة الأدمن</a>
            )}
            {user.callCenterMemberships?.some((m) => m.role === "ADMIN") && mode !== "company" && (
              <a className="quiet" href="/?workspace=company" style={{ display: "block" }}>فتح مساحة الشركة</a>
            )}
            {user.callCenterMemberships?.length > 0 && mode !== "callcenter" && (
              <a className="quiet" href="/?workspace=callcenter" style={{ display: "block" }}>فتح بوابة الكول سنتر</a>
            )}
            {user.doctorMemberships?.length > 0 && mode !== "doctor" && (
              <a className="quiet" href="/?workspace=doctor" style={{ display: "block" }}>فتح بوابة الطبيب</a>
            )}
            {mode !== "individual" && (
              <a className="quiet" href="/?workspace=individual" style={{ display: "block" }}>العودة لمساحة الفرد</a>
            )}
          </div>
        </div>
        <nav className="portal-nav" aria-label={space}>
          {navItems.map(([id, icon, name]) => (
            <button
              key={id}
              type="button"
              onClick={() => navigate(id)}
              aria-current={page === id ? "page" : undefined}
            >
              <span className="portal-nav-icon" aria-hidden="true">
                {icon}
              </span>
              <span>{name}</span>
              {id === "documents" && alerts > 0 && (
                <span
                  className="portal-nav-count"
                  aria-label={`${alerts} مستند للمراجعة`}
                >
                  {number.format(alerts)}
                </span>
              )}
            </button>
          ))}
        </nav>
        <div className="portal-sidebar-foot">
          <span className="portal-avatar" aria-hidden="true">
            {(user.name || user.email)?.[0]?.toUpperCase() ?? "م"}
          </span>
          <span>
            <strong dir="auto">{user.name || "حسابي"}</strong>
            <small dir="ltr">{user.email}</small>
          </span>
          <button
            type="button"
            onClick={onLogout}
            aria-label="تسجيل الخروج"
            title="تسجيل الخروج"
          >
            ↪
          </button>
        </div>
      </aside>
      <div className="portal-content">
        <header className="portal-topbar">
          <p>
            <span>{space}</span>
            <span className="portal-divider" aria-hidden="true">
              /
            </span>
            <strong>{title}</strong>
          </p>
          <div className="actions">
            <time>{fullDate.format(new Date())}</time>
            {topRight}
            {mode === "individual" && (
              <>
                <button
                  className="search-shortcut"
                  type="button"
                  onClick={onSearch}
                >
                  <span aria-hidden="true">⌕</span> ابحث في السجل{" "}
                  <kbd dir="ltr">Ctrl K</kbd>
                </button>
                <button type="button" onClick={onUpload}>
                  رفع مستند <span aria-hidden="true">＋</span>
                </button>
              </>
            )}
          </div>
        </header>
        <main className="portal-workspace">{children}</main>
      </div>

      <nav className="mobile-bottom-nav" aria-label="التنقل السريع">
        {primaryNav.map(([id, icon, name]) => (
          <button
            key={id}
            type="button"
            className={page === id ? "is-active" : ""}
            aria-current={page === id ? "page" : undefined}
            onClick={() => goTo(id)}
          >
            <span className="mobile-nav-icon" aria-hidden="true">{icon}</span>
            <span className="mobile-nav-label">{name}</span>
          </button>
        ))}
        {overflowNav.length > 0 && (
          <button
            type="button"
            className={moreOpen || overflowNav.some(([id]) => id === page) ? "is-active" : ""}
            aria-expanded={moreOpen}
            onClick={() => setMoreOpen((v) => !v)}
          >
            <span className="mobile-nav-icon" aria-hidden="true">☰</span>
            <span className="mobile-nav-label">المزيد</span>
          </button>
        )}
      </nav>

      {moreOpen && (
        <div
          className="mobile-sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="المزيد من الأقسام"
          onClick={() => setMoreOpen(false)}
        >
          <div className="mobile-sheet" onClick={(e) => e.stopPropagation()}>
            <header className="section-head" style={{ marginBottom: "0.65rem" }}>
              <h3 style={{ margin: 0 }}>باقي الأقسام</h3>
              <button
                type="button"
                className="ghost"
                style={{ minWidth: "44px", minHeight: "44px" }}
                onClick={() => setMoreOpen(false)}
                aria-label="إغلاق القائمة"
              >
                ×
              </button>
            </header>
            <div className="mobile-sheet-list">
              {overflowNav.map(([id, icon, name]) => (
                <button
                  key={id}
                  type="button"
                  className={page === id ? "is-active" : ""}
                  onClick={() => goTo(id)}
                >
                  <span aria-hidden="true">{icon}</span>
                  <span>{name}</span>
                </button>
              ))}
              {user.platformRole === "OPERATOR" && mode !== "operations" && (
                <a className="button secondary" href="/?workspace=operations">فتح لوحة الأدمن</a>
              )}
              {user.callCenterMemberships?.some((m) => m.role === "ADMIN") && mode !== "company" && (
                <a className="button secondary" href="/?workspace=company">فتح مساحة الشركة</a>
              )}
              {user.callCenterMemberships?.length > 0 && mode !== "callcenter" && (
                <a className="button secondary" href="/?workspace=callcenter">فتح بوابة الكول سنتر</a>
              )}
              {user.doctorMemberships?.length > 0 && mode !== "doctor" && (
                <a className="button secondary" href="/?workspace=doctor">فتح بوابة الطبيب</a>
              )}
              {mode !== "individual" && (
                <a className="button secondary" href="/?workspace=individual">العودة لمساحة الفرد</a>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function SectionTitle({ title, detail, action }) {
  return (
    <div className="portal-heading">
      <div>
        <h1>{title}</h1>
        {detail && <p>{detail}</p>}
      </div>
      {action}
    </div>
  );
}

export function Stat({ icon, tone = "mint", label, value, detail, onClick }) {
  const content = (
    <>
      <span className={`stat-icon ${tone}`} aria-hidden="true">
        {icon}
      </span>
      <span className="stat-label">{label}</span>
      <strong>
        {typeof value === "number" ? number.format(value) : value}
      </strong>
      {detail && <small>{detail}</small>}
    </>
  );
  return onClick ? (
    <button type="button" className="portal-stat" onClick={onClick}>
      {content}
    </button>
  ) : (
    <div className="portal-stat">{content}</div>
  );
}

export function Activity({ items, title = "آخر النشاط", references = false }) {
  return (
    <section className="panel portal-panel">
      <h2>{title}</h2>
      {items.length ? (
        <ol className="activity-list">
          {items.map((item) => (
            <li key={item.id}>
              <span className="activity-dot" aria-hidden="true" />
              <div>
                <strong>{actionNames[item.action] || "نشاط مسجل"}</strong>
                <small>{minute.format(new Date(item.createdAt))}</small>
                {references && (
                  <small>
                    المنفّذ:{" "}
                    {item.actorName || item.actorEmail ? (
                      <>
                        {item.actorName ? <bdi>{item.actorName}</bdi> : null}
                        {item.actorName && item.actorEmail ? " · " : null}
                        {item.actorEmail ? <bdi dir="ltr">{item.actorEmail}</bdi> : null}
                      </>
                    ) : (
                      <bdi>{item.actorId}</bdi>
                    )}
                  </small>
                )}
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="empty">
          ستظهر عمليات الحساب هنا عند بدء استخدام البوابة.
        </p>
      )}
    </section>
  );
}

export function PersonalOverview({
  stats,
  entries,
  tasks,
  card,
  navigate,
  labels,
}) {
  const review = stats.documents?.REVIEW ?? 0;
  const all = (counts) =>
    Object.values(counts ?? {}).reduce((sum, count) => sum + count, 0);
  return (
    <div className="portal-overview">
      <section className="portal-hero">
        <div className="portal-hero-copy">
          <span className="hero-kicker">نظرة عامة على حسابك</span>
          <h1>ملفك الطبي</h1>
          <p>تابع سجلك ومستنداتك ومواعيدك، وتحكّم في مشاركة ملخص الطوارئ.</p>
          <div className="actions">
            <button onClick={() => navigate("documents")}>
              رفع روشتة أو تحليل
            </button>
            <button
              className="hero-secondary"
              onClick={() => navigate("timeline")}
            >
              فتح السجل الطبي
            </button>
          </div>
        </div>
        <div className="hero-decoration" aria-hidden="true">
          <span>✚</span>
        </div>
      </section>
      <div className="stat-grid">
        <Stat
          icon="▤"
          label="بنود السجل"
          value={all(stats.entries)}
          detail="الحالات والأدوية والتحاليل"
          onClick={() => navigate("timeline")}
        />
        <Stat
          icon="▧"
          tone="blue"
          label="المستندات"
          value={all(stats.documents)}
          detail={
            review
              ? `${number.format(review)} جاهز للمراجعة`
              : "الروشتات والتحاليل المرفوعة"
          }
          onClick={() => navigate("documents")}
        />
        <Stat
          icon="◷"
          tone="amber"
          label="المتابعات المفتوحة"
          value={stats.openTasks ?? 0}
          detail="مواعيد ومهام شخصية"
          onClick={() => navigate("tasks")}
        />
        <Stat
          icon="✚"
          tone="rose"
          label="بطاقة الطوارئ"
          value={card?.active ? "مفعّلة" : "غير مفعّلة"}
          detail="معاينة ومشاركة وطباعة"
          onClick={() => navigate("emergency")}
        />
      </div>
      <div className="overview-columns">
        <section className="panel portal-panel">
          <header className="section-head">
            <h2>آخر بنود السجل</h2>
            <button className="ghost" onClick={() => navigate("timeline")}>
              عرض السجل
            </button>
          </header>
          {entries.length ? (
            entries.slice(0, 4).map((entry) => (
              <div className="overview-row" key={entry.id}>
                <span className="row-symbol" aria-hidden="true">
                  ▤
                </span>
                <div>
                  <strong>{entry.title}</strong>
                  <small>
                    {labels[entry.kind]} ·{" "}
                    {entry.documentId ? "مستند تمت مراجعته" : "إدخال يدوي"}
                  </small>
                </div>
              </div>
            ))
          ) : (
            <p className="empty">ابدأ بإضافة حالة أو دواء أو نتيجة تحليل.</p>
          )}
        </section>
        <section className="panel portal-panel">
          <header className="section-head">
            <h2>المتابعات القادمة</h2>
            <button className="ghost" onClick={() => navigate("tasks")}>
              إدارة المتابعات
            </button>
          </header>
          {tasks.length ? (
            tasks.slice(0, 4).map((task) => (
              <div className="overview-row" key={task.id}>
                <span className="row-symbol amber" aria-hidden="true">
                  ◷
                </span>
                <div>
                  <strong>{task.title}</strong>
                  <small>{minute.format(new Date(task.dueAt))}</small>
                </div>
              </div>
            ))
          ) : (
            <p className="empty">أضف موعدًا أو متابعة لتظهر هنا.</p>
          )}
        </section>
      </div>
    </div>
  );
}

export function TaskCenter({ tasks, create, change, createMedicationReminder, initialMedication }) {
  const [filter, setFilter] = useState("open");
  const [medName, setMedName] = useState(initialMedication?.name || "");
  const [medDose, setMedDose] = useState(initialMedication?.dose || "");
  const [intervalHours, setIntervalHours] = useState("12");
  const [days, setDays] = useState("3");
  const rows = filter === "open" ? tasks.open : tasks.completed;
  return (
    <>
      <SectionTitle
        title="المواعيد وتنبيهات الأدوية"
        detail="سجّل مواعيدك وجدول تنبيهات الأدوية ليظهر لك إشعار في الموعد المحدد."
      />
      <div className="two-col">
        <section className="panel portal-panel">
          <header className="section-head">
            <h2>قائمة المواعيد والتنبيهات</h2>
          </header>
          <div className="segmented" aria-label="حالة المتابعة">
            <button
              className={filter === "open" ? "is-active" : ""}
              onClick={() => setFilter("open")}
            >
              مفتوحة
            </button>
            <button
              className={filter === "completed" ? "is-active" : ""}
              onClick={() => setFilter("completed")}
            >
              مكتملة
            </button>
          </div>
          {rows.length ? (
            rows.map((task) => (
              <div className="record" key={task.id}>
                <div>
                  <strong>{task.title}</strong>
                  <small>
                    {taskNames[task.kind]} ·{" "}
                    {minute.format(new Date(task.dueAt))}
                  </small>
                  {!task.completedAt && Date.parse(task.dueAt) < Date.now() && (
                    <span className="badge badge-warn">حان الموعد</span>
                  )}
                </div>
                <button
                  className="ghost"
                  onClick={() => change(task.id, !task.completedAt)}
                >
                  {task.completedAt ? "إعادة الفتح" : "تمت"}
                </button>
              </div>
            ))
          ) : (
            <p className="empty">لا توجد متابعات في هذه الحالة.</p>
          )}
        </section>
        <div style={{ display: "grid", gap: "1rem", alignContent: "start" }}>
          {createMedicationReminder && (
            <section className="panel portal-panel">
              <h2>💊 جدولة تنبيه دواء</h2>
              <form
                className="form"
                onSubmit={(event) => {
                  event.preventDefault();
                  const form = event.currentTarget;
                  const values = new FormData(form);
                  createMedicationReminder(
                    {
                      medicationName: medName.trim(),
                      ...(medDose.trim() ? { dose: medDose.trim() } : {}),
                      startAt: new Date(values.get("startAt")).toISOString(),
                      intervalHours: Number(intervalHours),
                      days: Number(days),
                    },
                    () => {
                      form.reset();
                      setMedName("");
                      setMedDose("");
                    },
                  );
                }}
              >
                <div className="two-col">
                  <label>
                    اسم الدواء
                    <input
                      value={medName}
                      onChange={(e) => setMedName(e.target.value)}
                      required
                      maxLength={120}
                      placeholder="مثال: أوجمنتين 1 جم"
                    />
                  </label>
                  <label>
                    الجرعة (اختياري)
                    <input
                      value={medDose}
                      onChange={(e) => setMedDose(e.target.value)}
                      maxLength={80}
                      placeholder="مثال: قرص واحد"
                    />
                  </label>
                </div>
                <label>
                  موعد أول جرعة
                  <input type="datetime-local" name="startAt" required />
                </label>
                <div className="two-col">
                  <label>
                    التكرار
                    <select value={intervalHours} onChange={(e) => setIntervalHours(e.target.value)}>
                      <option value="0">مرة واحدة فقط</option>
                      <option value="6">كل 6 ساعات</option>
                      <option value="8">كل 8 ساعات</option>
                      <option value="12">كل 12 ساعة</option>
                      <option value="24">مرة يوميًا</option>
                    </select>
                  </label>
                  {intervalHours !== "0" && (
                    <label>
                      لمدة (أيام)
                      <input
                        type="number"
                        min={1}
                        max={14}
                        value={days}
                        onChange={(e) => setDays(e.target.value)}
                        required
                      />
                    </label>
                  )}
                </div>
                <button>تفعيل تنبيه الدواء</button>
              </form>
            </section>
          )}
          <section className="panel portal-panel">
            <h2>إضافة موعد أو متابعة عامة</h2>
            <form
              className="form"
              onSubmit={(event) => {
                event.preventDefault();
                const form = event.currentTarget;
                const values = new FormData(form);
                create(
                  {
                    kind: values.get("kind"),
                    title: values.get("title"),
                    dueAt: new Date(values.get("dueAt")).toISOString(),
                  },
                  () => form.reset(),
                );
              }}
            >
              <label>
                النوع
                <select name="kind">
                  {Object.entries(taskNames).map(([id, title]) => (
                    <option key={id} value={id}>
                      {title}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                عنوان المتابعة
                <input name="title" required maxLength={180} />
              </label>
              <label>
                اليوم والوقت
                <input type="datetime-local" name="dueAt" required />
              </label>
              <button>حفظ المتابعة</button>
            </form>
          </section>
        </div>
      </div>
    </>
  );
}
