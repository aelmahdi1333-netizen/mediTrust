export const dayInZone = (value, timezone) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(value)).map(p => [p.type,p.value]));
  return [parts.year,parts.month,parts.day].join('-');
};
export const addDays = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0,10);
export const clinicDays = (from, schedules) => Array.from({length:35}, (_, i) => addDays(from,i)).filter(date => schedules.some(s => s.weekday === (new Date(date+'T00:00:00Z').getUTCDay() || 7)));
export const slotGroup = (value, timezone) => {
  const hour = Number(new Intl.DateTimeFormat('en-GB', {timeZone:timezone,hour:'numeric',hourCycle:'h23'}).format(new Date(value)));
  return hour < 12 ? 0 : hour < 17 ? 1 : 2;
};
export const holdBody = slot => ({slotId:slot.id});
export function confirmBody(form, hold) {
  const allowed = new Set(['visitType','firstName','lastName','gender','dateOfBirth','contactMobile','contactEmail','sponsorId']);
  const body = Object.fromEntries([...form].filter(([key])=>allowed.has(key)));
  if (!body.contactEmail) delete body.contactEmail;
  if (!body.sponsorId) delete body.sponsorId;
  return {...body, holdId:hold.id};
}
