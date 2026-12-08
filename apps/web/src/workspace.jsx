import React, { useState } from "react";

const number = new Intl.NumberFormat("ar-EG");
const minute = new Intl.DateTimeFormat("ar-EG", {
  dateStyle: "medium",
  timeStyle: "short",
});
const fullDate = new Intl.DateTimeFormat("ar-EG", {
  weekday: "long",
  month: "long",
  day: "numeric",
});
const actionNames = {
  "medical.entry.created": "إضافة بند للسجل الطبي",
  "medical.entry.edited": "تعديل بند في السجل الطبي",
  "medical.entry.archived": "أرشفة بند من السجل الطبي",
  "medical.entry.restored": "استعادة بند من الأرشيف",
  "medical.timeline.exported": "تنزيل نسخة من السجل الطبي",
  "medical.document.created": "رفع مستند جديد",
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
    ["timeline", "▤", "السجل الطبي"],
    ["documents", "▧", "مركز المستندات"],
    ["reviews", "🎧", "مراجعة الكول سنتر والطبيب"],
    ["trends", "📈", "تحليل النتائج والتعارضات"],
    ["dependents", "◎", "ملفات العائلة"],
    ["tasks", "◷", "المواعيد والمتابعات"],
    ["emergency", "✚", "بطاقة الطوارئ والعيادة"],
    ["membership", "◇", "عضوية الشركة"],
    ["activity", "≋", "سجل النشاط"],
    ...accountNavigation,
  ],
  company: [
    ["overview", "◈", "نظرة عامة"],
    ["call-center", "🎧", "بوابة الكول سنتر"],
    ["members", "◇", "دليل الأعضاء"],
    ["invitations", "✉", "الدعوات"],
    ["settings", "⚙", "إعدادات الشركة"],
    ["membership", "▣", "طلبات التسجيل"],
    ...accountNavigation,
  ],
  callcenter: [
    ["overview", "🎧", "مراجعات الكول سنتر"],
    ...accountNavigation,
  ],
  operations: [
    ["overview", "◈", "إدارة الشركات"],
    ["platform-analytics", "▦", "إحصائيات المنصة"],
    ["platform-call-center", "🎧", "مراجعات الكول سنتر"],
    ["platform-accounts", "◇", "إدارة الحسابات"],
    ["platform-models", "⚙", "إدارة الموديلز"],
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
  const company = mode === "individual" ? user.membership?.company : undefined;
  const title =
    navigation[mode].find(([id]) => id === page)?.[2] ?? navigation[mode][0][2];
  const space = {
    individual: "مساحة الفرد",
    company: "مساحة الشركة",
    callcenter: "بوابة الكول سنتر",
    operations: "إدارة المنصة",
    doctor: "بوابة الطبيب والمستشفى",
  }[mode];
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
            ✚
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
            {(user.callCenterMemberships?.length > 0 || user.platformRole === "OPERATOR") && mode !== "callcenter" && (
              <a className="quiet" href="/?workspace=callcenter" style={{ display: "block" }}>فتح بوابة الكول سنتر</a>
            )}
            {user.doctorMemberships?.length > 0 && mode !== "doctor" && (
              <a className="quiet" href="/?workspace=doctor" style={{ display: "block" }}>فتح بوابة الطبيب</a>
            )}
            {(mode === "operations" || mode === "doctor" || mode === "callcenter") && (
              <a className="quiet" href="/?workspace=individual" style={{ display: "block" }}>العودة لمساحة الفرد</a>
            )}
          </div>
        </div>
        <nav className="portal-nav" aria-label={space}>
          {navigation[mode].map(([id, icon, name]) => (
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
                {references && <small>الحساب <bdi>{item.actorId}</bdi> · المرجع <bdi>{item.resourceId}</bdi></small>}
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="empty">
          عمليات الحساب هتظهر هنا لما تبدأ استخدام البوابة.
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
            <p className="empty">ضيف موعد أو متابعة علشان تظهر هنا.</p>
          )}
        </section>
      </div>
    </div>
  );
}

export function TaskCenter({ tasks, create, change }) {
  const [filter, setFilter] = useState("open");
  const rows = filter === "open" ? tasks.open : tasks.completed;
  return (
    <>
      <SectionTitle
        title="المواعيد والمتابعات"
        detail="سجّل مواعيدك ومهامك الشخصية وتابع اللي خلص منها."
      />
      <div className="two-col">
        <section className="panel portal-panel">
          <header className="section-head">
            <h2>قائمة المتابعات</h2>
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
                    <span className="badge badge-warn">فات وقتها</span>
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
            <p className="empty">مفيش متابعات في الحالة دي.</p>
          )}
        </section>
        <section className="panel portal-panel">
          <h2>إضافة متابعة</h2>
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
    </>
  );
}
