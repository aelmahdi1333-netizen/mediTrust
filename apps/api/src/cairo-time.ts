// Facility timestamps are independent of the caller's and server's local timezone.
const formatter=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',timeZoneName:'longOffset'});
export function cairoTimestamp(value:Date):string {
 const p=Object.fromEntries(formatter.formatToParts(value).map(x=>[x.type,x.value]));
 const offset=p.timeZoneName==='GMT'?'+00:00':p.timeZoneName.replace('GMT','');
 const fraction=String(value.getUTCMilliseconds()).padStart(3,'0');
 return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}.${fraction}${offset}`;
}
export function cairoDate(value:Date):string {return cairoTimestamp(value).slice(0,10);}
export function cairoLocalInstant(date:string,hour:number,minute=0):Date {
 // Demo schedules use daytime hours, so the local instant is never ambiguous at a DST transition.
 const desired=Date.parse(date+'T'+String(hour).padStart(2,'0')+':'+String(minute).padStart(2,'0')+':00Z');
 let instant=new Date(desired);
 for(let attempt=0;attempt<4;attempt++){
  const local=cairoTimestamp(instant).slice(0,23);
  const delta=desired-Date.parse(local+'Z');
  if(!delta)return instant;
  instant=new Date(instant.getTime()+delta);
 }
 throw new Error('Invalid or ambiguous Cairo local datetime');
}
