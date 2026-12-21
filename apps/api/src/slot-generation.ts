import { BadRequestException } from '@nestjs/common';

const dayMs = 86_400_000;
const minuteMs = 60_000;
export type ClinicSchedule = { weekday: number; startMinute: number; endMinute: number; slotMinutes: number; timezone: string };

export function calendarDate(value: string) {
  const d = new Date(`${value}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== value) {
    throw new BadRequestException('Invalid clinic date');
  }
  return d.getTime();
}

export function clinicDateRange(from: string, to: string) {
  const start = calendarDate(from), end = calendarDate(to);
  if (end < start || end - start >= 35 * dayMs) throw new BadRequestException('Choose a date range of up to 35 days');
  return { start, end };
}

function formatter(timezone: string) {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }); }
  catch { throw new BadRequestException('Invalid clinic timezone'); }
}

function localAsUtc(format: Intl.DateTimeFormat, instant: number) {
  const p = Object.fromEntries(format.formatToParts(new Date(instant)).map(part => [part.type, part.value]));
  return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
}

// Explicit DST disambiguation: find possible offsets around the local wall
// time. A nonexistent or ambiguous clinic boundary is not silently moved.
function uniqueInstant(format: Intl.DateTimeFormat, wall: number) {
  const offsets = new Set<number>();
  for (let hours = -36; hours <= 36; hours += 6) {
    const probe = wall + hours * 3_600_000;
    offsets.add(localAsUtc(format, probe) - probe);
  }
  const candidates = [...offsets].map(offset => wall - offset).filter(candidate => localAsUtc(format, candidate) === wall);
  return candidates.length === 1 ? candidates[0] : null;
}

export function generateClinicSlots(schedule: ClinicSchedule, from: string, to: string) {
  const { start, end } = clinicDateRange(from, to);
  const { weekday, startMinute, endMinute, slotMinutes, timezone } = schedule;
  if (![weekday, startMinute, endMinute, slotMinutes].every(Number.isInteger) || weekday < 1 || weekday > 7 || startMinute < 0 ||
      endMinute > 1440 || slotMinutes < 1 || slotMinutes > 720 || endMinute - startMinute < slotMinutes) {
    throw new BadRequestException('Invalid clinic schedule');
  }
  const format = formatter(timezone);
  const slots: { startAt: Date; endAt: Date }[] = [];
  for (let day = start; day <= end; day += dayMs) {
    const isoWeekday = new Date(day).getUTCDay() || 7;
    if (isoWeekday !== weekday) continue;
    const opens = uniqueInstant(format, day + startMinute * minuteMs);
    const closes = uniqueInstant(format, day + endMinute * minuteMs);
    if (opens === null || closes === null || closes <= opens) continue;
    for (let instant = opens; instant + slotMinutes * minuteMs <= closes; instant += slotMinutes * minuteMs) {
      slots.push({ startAt: new Date(instant), endAt: new Date(instant + slotMinutes * minuteMs) });
    }
  }
  return slots;
}
