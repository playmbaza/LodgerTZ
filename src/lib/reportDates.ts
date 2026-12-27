export type ReportPeriod = 'today' | 'month' | 'last' | 'custom'
export function tanzaniaDate(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {timeZone:'Africa/Dar_es_Salaam',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now)
  return ['year','month','day'].map(k=>parts.find(p=>p.type===k)?.value).join('-')
}
export function shiftDate(day:string,offset:number):string {
  const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+offset)
  return d.toISOString().slice(0,10)
}
export function reportRange(period:ReportPeriod,today:string,customFrom:string,customTo:string) {
  const first=today.slice(0,7)+'-01'
  if(period==='today')return {from:today,to:shiftDate(today,1)}
  if(period==='month')return {from:first,to:shiftDate(today,1)}
  if(period==='last')return {from:shiftDate(first,-1).slice(0,7)+'-01',to:first}
  if(!/^\d{4}-\d{2}-\d{2}$/.test(customFrom)||!/^\d{4}-\d{2}-\d{2}$/.test(customTo)||customFrom>customTo||customTo>today)return null
  const count=(Date.parse(customTo)-Date.parse(customFrom))/86400000+1
  return count>0&&count<=366?{from:customFrom,to:shiftDate(customTo,1)}:null
}
