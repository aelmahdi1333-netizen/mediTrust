export function normalizeArabicDigits(value) {
  return String(value ?? "").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
}

const TIMES_AR = {
  "1": "مرة واحدة يومياً",
  "2": "مرتين يومياً",
  "3": "3 مرات يومياً",
  "4": "4 مرات يومياً",
};

function qtyUnitAr(rawQty) {
  if (rawQty === "1") return "وحدة واحدة";
  if (rawQty === "2") return "وحدتان";
  if (rawQty === "1/2" || rawQty === "½") return "نصف وحدة";
  if (rawQty === "3" || rawQty === "4") return `${rawQty} وحدات`;
  return null;
}

export function explainFrequencyAr(raw) {
  if (!raw) return "";
  const cleaned = normalizeArabicDigits(raw).replace(/\s+/g, " ").trim();
  if (!cleaned) return "";

  // e.g. "١ م ×٢" / "1م × 2" -> 1 spoon twice daily
  const spoonMatch = /^1\s*م\s*[×xX*]\s*([1-4])$/.exec(cleaned);
  if (spoonMatch) return `ملعقة واحدة ${TIMES_AR[spoonMatch[1]]}`;

  // e.g. "١×٢" -> 1 unit twice daily (NEVER double qty or invent form)
  const qtyTimesMatch = /^([1-4]|1\/2|½)\s*[×xX*]\s*([1-4])$/.exec(cleaned);
  if (qtyTimesMatch) {
    const qty = qtyUnitAr(qtyTimesMatch[1]);
    if (qty) return `${qty} ${TIMES_AR[qtyTimesMatch[2]]}`;
  }

  // e.g. "×٢" -> twice daily, explicitly flagging missing per-dose quantity
  const justTimesMatch = /^[×xX*]\s*([1-4])$/.exec(cleaned);
  if (justTimesMatch) {
    return `${TIMES_AR[justTimesMatch[1]]} (الكمية في المرة غير واضحة — يحتاج مراجعة)`;
  }

  const abbr = cleaned.toUpperCase();
  if (abbr === "OD" || abbr === "QD") return "مرة واحدة يومياً";
  if (abbr === "BID") return "مرتين يومياً";
  if (abbr === "TID") return "3 مرات يومياً";
  if (abbr === "QID") return "4 مرات يومياً";
  if (abbr === "PRN") return "عند اللزوم";

  // Plain Arabic already written out
  if (cleaned === "مرة واحدة يومياً" || cleaned === "مرة يومياً" || cleaned === "مرة يوميا") return "مرة واحدة يومياً";
  if (cleaned === "مرتين يومياً" || cleaned === "مرتين يوميا") return "مرتين يومياً";
  if (/^([3-4])\s*مرات\s*يومياً?$/.test(cleaned)) return `${cleaned.match(/^([3-4])/)[1]} مرات يومياً`;

  if (/^مساءً?$/.test(cleaned)) return "مساءً (الكمية/التكرار يحتاج مراجعة إذا لم يُذكر)";
  if (/^صباحاً?$/.test(cleaned)) return "صباحاً (الكمية/التكرار يحتاج مراجعة إذا لم يُذكر)";

  // Unknown or ambiguous shorthand: never assert a number or frequency
  return `غير واضح في المستند («${cleaned}») — يحتاج مراجعة`;
}

function hasFormContradiction(form, prose) {
  if (!prose) return false;
  const f = String(form ?? "").toLowerCase();
  const p = String(prose).toLowerCase();
  const mentionsSpoon = /ملعقة|ملاعق|شراب/.test(p);
  const mentionsSpray = /بخاخ|بخة|بختين/.test(p);
  const mentionsTablet = /قرص|أقراص|اقراص|كبسول/.test(p);
  // If saved form is absent, prose must not assert a specific physical form as fact
  if (!f) return mentionsSpoon || mentionsSpray || mentionsTablet;
  if (/بخاخ|spray/.test(f) && (mentionsSpoon || mentionsTablet)) return true;
  if (/شراب|syrup/.test(f) && (mentionsSpray || mentionsTablet)) return true;
  if (/قرص|أقراص|tablet|كبسول|capsule/.test(f) && (mentionsSpray || mentionsSpoon)) return true;
  return false;
}

export function explainRowForPatient(detectedType, row) {
  const d = row?.details || {};
  const title = row?.title || "بند غير واضح";
  const prose = typeof row?.plainExplanationAr === "string" ? row.plainExplanationAr.trim() : "";

  if (detectedType === "PRESCRIPTION") {
    if (prose && !hasFormContradiction(d.form, prose)) {
      return prose;
    }
    const parts = [title];
    if (d.strength) parts.push(`بتركيز ${d.strength}`);
    if (d.form) parts.push(`(${d.form})`);
    if (d.dose) parts.push(`— الجرعة: ${d.dose}`);
    if (d.frequency) parts.push(`— ${explainFrequencyAr(d.frequency)}`);
    if (d.duration) parts.push(`— المدة: ${d.duration}`);
    const missing = [];
    if (!d.form) missing.push("الشكل");
    if (!d.dose && !/^[1-4]|1\/2|½/.test(normalizeArabicDigits(d.frequency || "").trim())) missing.push("الجرعة");
    if (!d.duration) missing.push("المدة");
    if (missing.length) parts.push(`· غير واضح في المستند (${missing.join(" / ")}) — يحتاج مراجعة`);
    return parts.join(" ");
  }

  if (prose) return prose;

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
