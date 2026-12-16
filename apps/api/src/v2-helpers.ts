import { randomUUID } from 'node:crypto';
import type { NotificationKind, Prisma } from './generated/prisma/client.js';

export function parseArabicNumber(raw: unknown): number | null {
  if (typeof raw !== 'string') return null;
  const normalized = raw
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[٫,]/g, '.')
    .trim();
  const match = /-?\d+(?:\.\d+)?/.exec(normalized);
  if (!match) return null;
  const num = Number(match[0]);
  return Number.isFinite(num) ? num : null;
}

export function parseReferenceRange(raw: unknown): { min: number | null; max: number | null } {
  if (typeof raw !== 'string' || !raw.trim()) return { min: null, max: null };
  const normalized = raw
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[٫,]/g, '.')
    .replace(/[–—]/g, '-')
    .trim();
  const between = /(-?\d+(?:\.\d+)?)\s*(?:-|to|إلى|الى)\s*(-?\d+(?:\.\d+)?)/i.exec(normalized);
  if (between) {
    const a = Number(between[1]);
    const b = Number(between[2]);
    if (Number.isFinite(a) && Number.isFinite(b)) return { min: Math.min(a, b), max: Math.max(a, b) };
  }
  const less = /(?:<|<=|أقل من)\s*(-?\d+(?:\.\d+)?)/i.exec(normalized);
  if (less) {
    const b = Number(less[1]);
    if (Number.isFinite(b)) return { min: null, max: b };
  }
  const greater = /(?:>|>=|أكثر من)\s*(-?\d+(?:\.\d+)?)/i.exec(normalized);
  if (greater) {
    const a = Number(greater[1]);
    if (Number.isFinite(a)) return { min: a, max: null };
  }
  return { min: null, max: null };
}

export function buildLabTrends(entries: Array<{
  id: string;
  title: string;
  details: unknown;
  occurredOn: Date | null;
  createdAt: Date;
}>) {
  const groups = new Map<string, {
    key: string;
    name: string;
    testName: string;
    unit: string | null;
    rangeText: string | null;
    minRef: number | null;
    maxRef: number | null;
    range: { min: number | null; max: number | null };
    points: Array<{ id: string; date: string; value: number; rawValue: string; unit: string | null; status: 'LOW' | 'NORMAL' | 'HIGH' | 'UNKNOWN' }>;
  }>();

  for (const e of entries) {
    const details = (e.details && typeof e.details === 'object' ? e.details : {}) as Record<string, unknown>;
    const rawValue = typeof details.value === 'string' ? details.value.trim() : '';
    const num = parseArabicNumber(rawValue);
    if (num === null) continue;
    const key = e.title.trim().toLowerCase().replace(/\s+/g, ' ');
    const unit = typeof details.unit === 'string' && details.unit.trim() ? details.unit.trim() : null;
    const rangeText = typeof details.range === 'string' && details.range.trim() ? details.range.trim() : null;
    const ref = parseReferenceRange(rangeText);
    const status: 'LOW' | 'NORMAL' | 'HIGH' | 'UNKNOWN' =
      ref.min !== null && num < ref.min ? 'LOW'
      : ref.max !== null && num > ref.max ? 'HIGH'
      : (ref.min !== null || ref.max !== null) ? 'NORMAL' : 'UNKNOWN';

    let group = groups.get(key);
    if (!group) {
      const cleanName = e.title.trim();
      group = {
        key,
        name: cleanName,
        testName: cleanName,
        unit,
        rangeText,
        minRef: ref.min,
        maxRef: ref.max,
        range: { min: ref.min, max: ref.max },
        points: [],
      };
      groups.set(key, group);
    } else {
      if (!group.unit && unit) group.unit = unit;
      if (!group.rangeText && rangeText) {
        group.rangeText = rangeText;
        group.minRef = ref.min;
        group.maxRef = ref.max;
        group.range = { min: ref.min, max: ref.max };
      }
    }
    const dt = (e.occurredOn ?? e.createdAt).toISOString().slice(0, 10);
    group.points.push({ id: e.id, date: dt, value: num, rawValue, unit, status });
  }

  return [...groups.values()]
    .map((g) => ({ ...g, points: g.points.sort((a, b) => a.date.localeCompare(b.date)) }))
    .sort((a, b) => b.points.length - a.points.length || a.name.localeCompare(b.name));
}

export function deterministicDrugWarnings(
  allergies: string[],
  medications: string[],
  candidateDrug?: string,
) {
  const warnings: Array<{ severity: 'HIGH' | 'MEDIUM' | 'LOW'; title: string; detail: string; recommendation: string }> = [];
  const allMeds = [...medications, ...(candidateDrug?.trim() ? [candidateDrug.trim()] : [])];
  const seen = new Map<string, string>();
  for (const med of allMeds) {
    const norm = med.trim().toLowerCase();
    if (!norm) continue;
    if (seen.has(norm)) {
      warnings.push({
        severity: 'MEDIUM',
        title: `تكرار دواء: ${med}`,
        detail: `الدواء "${med}" يظهر أكثر من مرة في قائمتك العلاجية.`,
        recommendation: 'تأكّد مع الطبيب أو الصيدلي من عدم تكرار الجرعة.',
      });
    } else {
      seen.set(norm, med);
    }
    for (const allergy of allergies) {
      const aNorm = allergy.trim().toLowerCase();
      if (aNorm.length >= 3 && (norm.includes(aNorm) || aNorm.includes(norm))) {
        warnings.push({
          severity: 'HIGH',
          title: `تعارض محتمل مع الحساسية: ${med}`,
          detail: `الدواء "${med}" يطابق حساسية مسجّلة لديك ("${allergy}").`,
          recommendation: 'لا تتناول هذا الدواء قبل مراجعة الطبيب فورًا.',
        });
      }
    }
  }
  return warnings;
}

export async function createUserNotification(
  tx: Pick<Prisma.TransactionClient, 'notification'>,
  userId: string,
  kind: NotificationKind,
  title: string,
  body: string,
  audience: 'USER' | 'OPERATOR' | 'COMPANY_ADMIN' = 'USER',
) {
  await tx.notification.create({
    data: {
      id: randomUUID(),
      userId,
      audience,
      kind,
      title: title.slice(0, 180),
      body: body.slice(0, 600),
    },
  });
}
