import { tr, useUiLanguage, uiError, isSwahili } from "../../lib/i18n"
import { useState, useRef } from 'react'
import { CalendarDays, Download, Plus } from 'lucide-react'
import { Link } from 'react-router-dom'
import { tanzaniaDate, shiftDate, reportRange, type ReportPeriod } from '../../lib/reportDates'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase, getSupabaseError } from '../../lib/supabase'
import { formatTZS } from '../../lib/money'
import { Kpi } from '../../components/Kpi'
import { StatusPill } from '../../components/StatusPill'
import { TextField, SelectField, SubmitButton } from '../../components/FormField'
import { EmptyState } from '../../components/EmptyState'
import { SkeletonCard, SkeletonTable } from '../../components/Skeleton'
import type { Database } from '../../types/database'

type Room = Database['public']['Tables']['rooms']['Row']
const STANDARD_ROOM_TYPES = ['Standard', 'Single', 'Double', 'Twin', 'Triple', 'Deluxe', 'Executive', 'Family', 'Suite', 'Dormitory']
const money = (value: number) => formatTZS(value * 100)
const requireClient = () => { if (!supabase) throw new Error('Supabase is not configured.'); return supabase }

export function OwnerWorkspace({ lodgeId, page }: { lodgeId: string; page: string }) {
  useUiLanguage()
  if (page === 'rooms') return <RoomManager lodgeId={lodgeId} />
  if (page === 'settings') return <><OwnerProfileSettings/><LodgeSettings lodgeId={lodgeId}/></>
  if (page === 'guest-ledger') return <OwnerLedger lodgeId={lodgeId} />
  return <OwnerOverview lodgeId={lodgeId} reports={page === 'revenue'} />
}

type ReportRow = {lodge_id:string;lodge_name:string;rooms:number;occupied:number;staff:number;pending:number;pending_payments:number;pending_checkouts:number;stays:number;guests:number;nights:number;booked:number;collected:number;refunded:number;expenses:number}
type ReportData = {lodges:ReportRow[];daily:{day:string;collected:number}[];shifts:{id:string;lodge_name:string;opened_at:string;closed_at:string|null;expected_cash:number|null;counted_cash:number|null;difference:number|null}[]}

function OwnerOverview({ lodgeId, reports }: { lodgeId: string; reports: boolean }) {
  useUiLanguage()
  const today=tanzaniaDate()
  const [period,setPeriod]=useState<ReportPeriod>('month')
  const [from,setFrom]=useState(today.slice(0,7)+'-01')
  const [to,setTo]=useState(today)
  const [scope,setScope]=useState('')
  const range=reportRange(period,today,from,to)
  const lodges=useQuery({queryKey:['owner-lodges'],queryFn:async()=>{
    const {data,error}=await requireClient().from('lodges').select('id,name,ward').eq('status','ACTIVE').order('name');if(error)throw error;return data
  }})
  const report=useQuery({queryKey:['owner-period',scope,range?.from,range?.to],enabled:!!range,queryFn:async()=>{
    const {data,error}=await requireClient().rpc('owner_period_report',{p_lodge:scope||null,p_from:range!.from,p_to:range!.to})
    if(error)throw error;return data as ReportData
  }})
  const rows=report.data?.lodges??[]
  const total=(key:Exclude<keyof ReportRow,'lodge_name'|'lodge_id'>)=>rows.reduce((sum,row)=>sum+Number(row[key]),0)
  const max=Math.max(1,...(report.data?.daily??[]).map(d=>Number(d.collected)))
  const exportReport=()=>{
    if(!range||!report.data)return
    const safe=(v:unknown)=>{let s=String(v);if(/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'}
    const columns=[tr("Lodge"),tr("Guests"),tr("Booked"),tr("Collected"),tr("Expenses"),tr("Refunds"),tr("Net cash")]
    const csv=[columns,...rows.map(r=>[r.lodge_name,r.guests,r.booked,r.collected,r.expenses,r.refunded,Number(r.collected)-Number(r.expenses)-Number(r.refunded)])].map(r=>r.map(safe).join(',')).join('\r\n')
    const url=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='LodgeLedger-'+range.from+'-'+shiftDate(range.to,-1)+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
  }
  return <>
    <section className="panel report-controls">
      <div className="section-heading"><div><h2>{tr(reports?"Revenue & reports":"Business overview")}</h2><p className="muted-text">{tr("Today")} · {today}</p></div><button className="secondary" disabled={!report.data||report.isFetching} onClick={exportReport}><Download size={16}/>{tr("Download CSV")}</button></div>
      <div className="report-filters"><label>{tr("Lodge")}<select aria-label={tr("Report lodge")} value={scope} onChange={e=>setScope(e.target.value)}><option value="">{tr("All lodges")}</option>{(lodges.data??[]).map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
      <label>{tr("Period")}<select value={period} onChange={e=>setPeriod(e.target.value as ReportPeriod)}><option value="today">{tr("Today")}</option><option value="month">{tr("Current month")}</option><option value="last">{tr("Last month")}</option><option value="custom">{tr("Custom dates")}</option></select></label>
      {period==='custom'&&<><label>{tr("From")}<input type="date" value={from} max={to||today} onChange={e=>setFrom(e.target.value)}/></label><label>{tr("To")}<input type="date" value={to} min={from} max={today} onChange={e=>setTo(e.target.value)}/></label></>}</div>
      {range?<div className="report-range"><span><CalendarDays size={15}/> {range.from} — {shiftDate(range.to,-1)}</span><span>{tr("Last updated")} {report.dataUpdatedAt?new Date(report.dataUpdatedAt).toLocaleTimeString(isSwahili()?'sw-TZ':'en-TZ',{timeZone:'Africa/Dar_es_Salaam',hour:'2-digit',minute:'2-digit'}):'—'}</span><button className="link-button" disabled={report.isFetching} onClick={()=>void report.refetch()}>{tr(report.isFetching?"Updating…":"Refresh")}</button></div>:<p className="form-error">{tr("Choose a valid date range of up to 366 days")}</p>}
      {lodges.error&&<p className="form-error">{uiError(getSupabaseError(lodges.error))}</p>}
    </section>
    {range&&(report.error?<p className="form-error" role="alert">{uiError(getSupabaseError(report.error))}</p>:report.isPending?<SkeletonCard lines={6}/>:report.data&&<>
      <div className="section-heading"><h2>{tr("Current lodge status")}</h2><span className="muted-text">{tr("Live status, not date-filtered")}</span></div>
      <div className="kpi-grid owner-kpi-grid"><Link className="kpi-link" to="/owner/lodges"><Kpi label={tr("Lodges")} value={String(rows.length)}/></Link><Link className="kpi-link" to="/owner/staff"><Kpi label={tr("Receptionists")} value={String(total('staff'))}/></Link><Kpi label={tr("Occupied rooms")} value={total('occupied')+' / '+total('rooms')}/><Kpi label={tr("Pending requests")} value={String(total('pending')+total('pending_payments')+total('pending_checkouts'))}/></div>
      <div className="section-heading"><h2>{tr("Results for selected dates")}</h2></div>
      <div className="kpi-grid owner-kpi-grid"><Kpi label={tr("Payments collected")} value={money(total('collected'))}/><Kpi label={tr("Booked turnover")} value={money(total('booked'))}/><Kpi label={tr("Expenses")} value={money(total('expenses'))}/><Kpi label={tr("Refunds")} value={money(total('refunded'))}/><Kpi label={tr("Net cash")} value={money(total('collected')-total('expenses')-total('refunded'))}/><Kpi label={tr("Guests")} value={String(total('guests'))}/><Kpi label={tr("Stays")} value={String(total('stays'))}/><Kpi label={tr("Booked room nights")} value={String(total('nights'))}/></div>
      <section className="panel"><div className="section-heading"><h2>{tr("Daily payments")}</h2><strong>{money(total('collected'))}</strong></div>
      {total('collected')===0?<EmptyState title={tr("No payments in this period")}/>:<div className="report-chart" role="img" aria-label={tr("Daily payments")}><div className="report-bars">{report.data.daily.map(d=><div className="report-bar-col" key={d.day} title={d.day+' · '+money(Number(d.collected))}><div className="report-bar" style={{height:Number(d.collected)/max*100+'%',minHeight:Number(d.collected)>0?3:0}}/></div>)}</div><div className="report-axis"><span>{range.from}</span><span>{shiftDate(range.to,-1)}</span></div></div>}
      </section>
      <section className="panel"><h2>{tr("Lodge breakdown")}</h2>{!rows.length?<EmptyState title={tr("No lodge data")}/>:<div className="table-wrap"><table><thead><tr><th>{tr("Lodge")}</th><th>{tr("Receptionists")}</th><th>{tr("Occupied rooms")}</th><th>{tr("Pending requests")}</th><th>{tr("Guests")}</th><th>{tr("Collected")}</th><th>{tr("Expenses")}</th></tr></thead><tbody>{rows.map(r=><tr key={r.lodge_id}><td>{r.lodge_name}{r.lodge_id===lodgeId&&<small className="muted-text"> · {tr("Active")}</small>}</td><td>{r.staff}</td><td>{r.occupied} / {r.rooms}</td><td>{r.pending+r.pending_payments+r.pending_checkouts}</td><td>{r.guests}</td><td>{money(r.collected)}</td><td>{money(r.expenses)}</td></tr>)}</tbody></table></div>}</section>
      {reports&&<section className="panel"><h2>{tr("Cash shifts in selected dates")}</h2>{!report.data.shifts.length?<EmptyState title={tr("No shifts yet")}/>:<><div className="table-wrap"><table><thead><tr><th>{tr("Lodge")}</th><th>{tr("Opened")}</th><th>{tr("Status")}</th><th>{tr("Expected")}</th><th>{tr("Counted")}</th><th>{tr("Difference")}</th></tr></thead><tbody>{report.data.shifts.map(s=><tr key={s.id}><td>{s.lodge_name}</td><td>{new Date(s.opened_at).toLocaleString(isSwahili()?'sw-TZ':'en-TZ',{timeZone:'Africa/Dar_es_Salaam'})}</td><td>{tr(s.closed_at?"Closed":"Open")}</td><td>{s.expected_cash==null?'—':money(s.expected_cash)}</td><td>{s.counted_cash==null?'—':money(s.counted_cash)}</td><td>{s.difference==null?'—':money(s.difference)}</td></tr>)}</tbody></table></div>{report.data.shifts.length===100&&<p className="muted-text">{tr("Showing up to 100 shifts")}</p>}</>}</section>}
    </>)}
  </>
}

function RoomManager({ lodgeId }: { lodgeId: string }) {
  useUiLanguage()
  const client = useQueryClient()
  const req = useRef(crypto.randomUUID())
  const [editing, setEditing] = useState<Room | null>(null)
  const [showForm,setShowForm]=useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const rooms = useQuery({ queryKey: ['owner-rooms', lodgeId], queryFn: async () => {
    const { data, error } = await requireClient().from('rooms').select('*').eq('lodge_id', lodgeId).order('number')
    if (error) throw error
    return data
  } })
  const categories = useQuery({ queryKey: ['owner-room-categories', lodgeId], queryFn: async () => {
    const { data, error } = await requireClient().from('room_categories').select('name').eq('lodge_id', lodgeId).eq('active', true).order('name')
    if (error) throw error
    return data
  } })
  const configured = (categories.data ?? []).map(category => category.name)
  const typeOptions = configured.length ? configured : [...new Set([...STANDARD_ROOM_TYPES, ...(rooms.data ?? []).map(room => room.room_type)])]
  const inactiveType = Boolean(editing && !typeOptions.includes(editing.room_type))
  const defaultType = editing ? (inactiveType ? '' : editing.room_type) : typeOptions.includes('Standard') ? 'Standard' : typeOptions[0]
  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    const number = String(values.get('number') ?? '').trim()
    const type = String(values.get('type') ?? '').trim()
    const rate = Number(values.get('rate'))
    const capacity = Number(values.get('capacity'))
    const extra = Number(values.get('extra'))
    if (categories.isPending || categories.isError || !number || !typeOptions.includes(type) || !Number.isSafeInteger(rate) || rate <= 0 || !Number.isInteger(capacity) || capacity < 1 || capacity > 20 || !Number.isSafeInteger(extra) || extra < 0) { setError('Enter valid room details and whole-number amounts.'); return }
    setBusy(true); setError(''); setMessage('')
    try {
      let id = editing?.id
      if (id) {
        const { error } = await requireClient().rpc('update_room', { p_room: id, p_number: number, p_room_type: type, p_rate: rate })
        if (error) throw error
      } else {
        const { data, error } = await requireClient().rpc('create_room', { p_lodge: lodgeId, p_number: number, p_room_type: type, p_rate: rate, p_request: req.current })
        if (error) throw error
        if (!data) throw new Error('Room creation returned no room ID.')
        id = data
      }
      const { error } = await requireClient().rpc('configure_room_capacity', { p_room: id, p_max_occupancy: capacity, p_additional_guest_charge: extra })
      if (error) throw error
      req.current = crypto.randomUUID(); setEditing(null); setShowForm(false); form.reset(); setMessage('Room saved.')
    } catch (e) { setError(getSupabaseError(e)) }
    finally { setBusy(false); await client.invalidateQueries({ queryKey: ['owner-rooms', lodgeId] }); await client.invalidateQueries({ queryKey: ['owner-period'] }) }
  }
  return <><div className="section-heading"><h2>{tr("Rooms")}</h2><button className="primary" disabled={busy} onClick={()=>{setEditing(null);setShowForm(v=>!v);setError('');setMessage('')}}><Plus size={16}/>{tr(showForm?"Close form":"Add room")}</button></div>{message&&!showForm&&<p className="form-success">{tr(message)}</p>}{showForm&&<article className="panel"><h2>{editing ? tr("Edit room ") + editing.number : tr("Add room")}</h2>
    <form key={editing?.id ?? 'new'} className="form-stack" onSubmit={save}><div className="form-grid">
      <TextField name="number" label={tr("Room number")} defaultValue={editing?.number} required maxLength={20} />
      <SelectField key={typeOptions.join('|')} name="type" label={tr("Room type")} options={inactiveType ? ['', ...typeOptions] : typeOptions} defaultValue={defaultType} hint={inactiveType ? tr("Choose an active room category.") : undefined} disabled={categories.isPending || categories.isError} required />
      <TextField name="rate" label={tr("Nightly rate (TZS)")} type="number" min={1} step={1} defaultValue={editing?.rate} required />
      <TextField name="capacity" label={tr("Maximum guests")} type="number" min={1} max={20} defaultValue={editing?.max_occupancy ?? 1} required />
      <TextField name="extra" label={tr("Extra guest charge (TZS)")} type="number" min={0} step={1} defaultValue={editing?.additional_guest_charge ?? 0} required />
    </div>{categories.isError && <p className="form-error" role="alert">{tr("Could not load room types.") + " "}<button type="button" className="link-button" onClick={()=>void categories.refetch()}>{tr("Retry")}</button></p>}{error && <p className="form-error" role="alert">{uiError(error)}</p>}{message && <p className="form-success" role="status">{tr(message)}</p>}
    <div><SubmitButton busy={busy} disabled={categories.isPending || categories.isError} idle={editing ? tr("Save changes") : tr("Add room")} pending={tr("Saving…")} className="primary" /> <button type="button" className="secondary" disabled={busy} onClick={() => {setEditing(null);setShowForm(false);setError('')}}>{tr("Cancel")}</button></div></form></article>}
    <article className="panel"><h2>{tr("Rooms")}</h2>{rooms.error ? <p className="form-error">{uiError(getSupabaseError(rooms.error))}</p> : rooms.isPending ? <SkeletonTable columns={5} /> : !rooms.data?.length ? <EmptyState title={tr("No rooms yet")} /> : <div className="table-wrap"><table><thead><tr><th>{tr("Room")}</th><th>{tr("Type")}</th><th>{tr("Rate")}</th><th>{tr("Capacity")}</th><th>{tr("Status")}</th><th></th></tr></thead><tbody>{rooms.data.map(room => <tr key={room.id}><td>{room.number}</td><td>{tr(room.room_type)}</td><td>{money(room.rate)}</td><td>{room.max_occupancy}</td><td><StatusPill value={room.status} /></td><td><button className="secondary" disabled={busy} onClick={() => { setEditing(room); setShowForm(true); setError(''); setMessage('') }}>{tr("Edit")}</button></td></tr>)}</tbody></table></div>}</article></>
}

type PendingGuest = {id:string;guest_reference?:string;room:string;created_at:string;details:{full_name:string}}
function OwnerLedger({ lodgeId }: { lodgeId: string }) {
  useUiLanguage()
  const client=useQueryClient()
  const [tab,setTab]=useState<'stays'|'pending'|'archived'>('stays')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [message,setMessage]=useState('')
  const [reporting,setReporting]=useState<{id:string;name:string}|null>(null)
  const [reason,setReason]=useState('')
  const request=useRef(crypto.randomUUID())
  const ledger=useQuery({queryKey:['owner-ledger',lodgeId,tab],enabled:tab!=='pending',queryFn:async()=>{
    const {data,error}=await requireClient().rpc('owner_stay_ledger_v3',{p_lodge:lodgeId,p_archived:tab==='archived',p_limit:100});if(error)throw error;return data
  }})
  const queue=useQuery({queryKey:['owner-ledger-pending',lodgeId],refetchInterval:5000,queryFn:async()=>{
    const {data,error}=await requireClient().rpc('reception_guest_queue_v2',{p_lodge:lodgeId});if(error)throw error;return (data as {checkins:PendingGuest[]}).checkins
  }})
  const action=async(kind:'archive'|'restore'|'decline'|'report',id:string)=>{
    if(busy)return
    if(kind==='archive'&&!window.confirm(tr("Hide this completed stay? Payments and receipts will be retained.")))return
    if(kind==='decline'&&!window.confirm(tr("Decline this guest request?")))return
    setBusy(true);setError('');setMessage('')
    try{
      const result=kind==='decline'?await requireClient().rpc('reception_review_guest_checkin',{p_request:id,p_approve:false}):kind==='report'?await requireClient().rpc('owner_report_guest',{p_lodge:lodgeId,p_stay:id,p_reason:reason.trim(),p_request:request.current}):await requireClient().rpc('owner_set_stay_archived',{p_lodge:lodgeId,p_stay:id,p_archived:kind==='archive'})
      if(result.error)throw result.error
      setReporting(null);setReason('');request.current=crypto.randomUUID()
      setMessage(kind==='archive'?'Stay removed from active ledger.':kind==='restore'?'Stay restored.':kind==='decline'?'Request declined.':'Guest report saved privately.')
      await client.invalidateQueries()
    }catch(e){setError(getSupabaseError(e))}finally{setBusy(false)}
  }
  const tabs=[['stays','Recent stays'],['pending','Pending check-ins'],['archived','Archived stays']] as const
  return <>
    <div className="ledger-tabs" role="group" aria-label={tr("Guest ledger")}>{tabs.map(([key,label])=><button key={key} className={key===tab?'primary':'secondary'} aria-pressed={key===tab} disabled={busy} onClick={()=>{setTab(key);setReporting(null);setError('');setMessage('')}}>{tr(label)}{key==='pending'&&queue.data?' ('+queue.data.length+')':''}</button>)}</div>
    {error&&<p className="form-error" role="alert">{uiError(error)}</p>}{message&&<p className="form-success" role="status">{tr(message)}</p>}
    {reporting&&<section className="panel"><h2>{tr("Report guest")} · {reporting.name}</h2><p className="muted-text">{tr("Internal lodge note only. Not sent to the authorities.")}</p><form className="form-stack" onSubmit={e=>{e.preventDefault();void action('report',reporting.id)}}><label>{tr("Reason")}<textarea required minLength={3} maxLength={500} rows={3} value={reason} onChange={e=>setReason(e.target.value)}/></label><div className="guest-inline"><SubmitButton busy={busy} disabled={reason.trim().length<3} idle={tr("Save report")} pending={tr("Saving…")}/><button type="button" className="secondary" disabled={busy} onClick={()=>{setReporting(null);setReason('')}}>{tr("Cancel")}</button></div></form></section>}
    {tab==='pending'?<section className="panel"><div className="section-heading"><h2>{tr("Pending check-ins")}</h2><Link to="/owner/guest-requests" className="secondary">{tr("Open guest requests")}</Link></div>{queue.error?<p className="form-error">{uiError(getSupabaseError(queue.error))}</p>:queue.isPending?<SkeletonTable columns={4}/>:!queue.data?.length?<EmptyState title={tr("No pending check-ins.")}/>:<div className="table-wrap"><table><thead><tr><th>{tr("Guest")}</th><th>{tr("Guest ID")}</th><th>{tr("Room")}</th><th>{tr("Actions")}</th></tr></thead><tbody>{queue.data.map(g=><tr key={g.id}><td>{g.details.full_name}</td><td>{g.guest_reference??'—'}</td><td>{g.room}</td><td><button className="secondary danger-text" disabled={busy} onClick={()=>void action('decline',g.id)}>{tr("Decline")}</button></td></tr>)}</tbody></table></div>}</section>:<article className="panel"><div className="section-heading"><h2>{tr(tab==='archived'?"Archived stays":"Recent stays")}</h2><button className="secondary" disabled={ledger.isFetching} onClick={()=>void ledger.refetch()}>{tr("Refresh")}</button></div>{ledger.error ? <p className="form-error">{uiError(getSupabaseError(ledger.error))}</p> : ledger.isPending ? <SkeletonTable columns={8} /> : !ledger.data?.length ? <EmptyState title={tr("No stays yet")} /> : <div className="table-wrap"><table><thead><tr><th>{tr("Guest")}</th><th>{tr("Guest ID")}</th><th>{tr("Room")}</th><th>{tr("Check-in")}</th><th>{tr("Booked")}</th><th>{tr("Paid")}</th><th>{tr("Balance")}</th><th>{tr("Status")}</th><th>{tr("Actions")}</th></tr></thead><tbody>{ledger.data.map(s => <tr key={s.stay_id}><td>{s.guest_name}{s.report_count>0&&<details className="guest-report-note"><summary>{tr("Reports")} ({s.report_count})</summary><p>{s.latest_report}</p></details>}</td><td><code>{s.guest_reference??"—"}</code></td><td>{s.room}</td><td>{new Date(s.check_in).toLocaleDateString(isSwahili()?'sw-TZ':'en-TZ',{timeZone:'Africa/Dar_es_Salaam'})}</td><td>{money(s.booked)}</td><td>{money(s.paid)}</td><td>{money(Number(s.booked) - Number(s.paid))}</td><td>{s.check_out ? tr("Checked out") : tr("Active")}</td><td><div className="ledger-actions">{tab==='archived'?<button className="secondary" disabled={busy} onClick={()=>void action('restore',s.stay_id)}>{tr("Restore")}</button>:<><button className="secondary" disabled={busy} onClick={()=>{setReporting({id:s.stay_id,name:s.guest_name});setReason('');setError('');request.current=crypto.randomUUID()}}>{tr("Report guest")}</button>{s.check_out&&<button className="secondary danger-text" disabled={busy} onClick={()=>void action('archive',s.stay_id)}>{tr("Remove")}</button>}</>}</div></td></tr>)}</tbody></table></div>}</article>}
  </>
}

export function LodgeSettings({ lodgeId, startEditing=false, onDone }: { lodgeId: string; startEditing?:boolean; onDone?:()=>void }) {
  useUiLanguage()
  const queryClient = useQueryClient()
  const [editing,setEditing]=useState(startEditing)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [message,setMessage]=useState('')
  const lodge=useQuery({queryKey:['owner-lodge',lodgeId],queryFn:async()=>{
    const {data,error}=await requireClient().from('lodges').select('id,name,owner_name,region,district,council,ward,phone,street').eq('id',lodgeId).single();if(error)throw error;return data
  }})
  const save=async(event:React.FormEvent<HTMLFormElement>)=>{
    event.preventDefault();if(!editing||busy)return
    const form=new FormData(event.currentTarget);setBusy(true);setError('');setMessage('')
    try{
      const {error}=await requireClient().rpc('owner_update_lodge_details',{p_lodge:lodgeId,p_name:String(form.get('name')??'').trim(),p_owner_name:String(form.get('owner')??'').trim(),p_phone:String(form.get('phone')??'').trim()||null,p_street:String(form.get('street')??'').trim()||null})
      if(error)throw error
      await queryClient.invalidateQueries();setEditing(false);setMessage('Settings saved.');onDone?.()
    }catch(e){setError(getSupabaseError(e))}finally{setBusy(false)}
  }
  if(lodge.error)return <p className="form-error">{uiError(getSupabaseError(lodge.error))}</p>
  if(!lodge.data)return <SkeletonCard lines={4}/>
  const l=lodge.data
  return <article className="panel"><div className="section-heading"><h2>{tr("Lodge details")}</h2>{!editing&&<button className="secondary" onClick={()=>{setEditing(true);setMessage('')}}>{tr("Edit details")}</button>}</div>
  <p className="muted-text">{[l.ward,l.council,l.district,l.region].filter(Boolean).join(' · ')}</p>
  {message&&<p className="form-success" role="status">{tr(message)}</p>}
  {!editing?<dl className="lodge-details-readonly">{[[tr("Lodge name"),l.name],[tr("Owner name"),l.owner_name],[tr("Phone"),l.phone],[tr("Street / address"),l.street]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value||'—'}</dd></div>)}</dl>:<form className="form-stack" onSubmit={save}><div className="form-grid"><TextField name="name" label={tr("Lodge name")} defaultValue={l.name} required minLength={2} maxLength={200}/><TextField name="owner" label={tr("Owner name")} defaultValue={l.owner_name} required minLength={2} maxLength={120}/><TextField name="phone" label={tr("Phone")} defaultValue={l.phone??''} maxLength={32}/><TextField name="street" label={tr("Street / address")} defaultValue={l.street??''} maxLength={200}/></div>{error&&<p className="form-error" role="alert">{uiError(error)}</p>}<div className="guest-inline"><SubmitButton busy={busy} idle={tr("Save settings")} pending={tr("Saving…")} className="primary"/><button type="button" className="secondary" disabled={busy} onClick={()=>{setEditing(false);setError('');onDone?.()}}>{tr("Cancel")}</button></div></form>}</article>
}

function OwnerProfileSettings(){
  useUiLanguage()
  const client=useQueryClient()
  const [editing,setEditing]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [message,setMessage]=useState('')
  const profile=useQuery({queryKey:['owner-my-profile'],queryFn:async()=>{
    const {data:auth,error:authError}=await requireClient().auth.getUser();if(authError||!auth.user)throw authError??new Error('Sign in again.')
    const {data,error}=await requireClient().from('profiles').select('full_name,phone,email').eq('user_id',auth.user.id).single();if(error)throw error;return data
  }})
  async function save(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault();if(busy||!editing)return
    const form=new FormData(event.currentTarget);setBusy(true);setError('');setMessage('')
    try{
      const {error}=await requireClient().rpc('owner_update_my_profile',{p_name:String(form.get('name')??'').trim(),p_phone:String(form.get('phone')??'').trim()||null})
      if(error)throw error
      await client.invalidateQueries({queryKey:['owner-my-profile']});setEditing(false);setMessage('Profile saved.')
    }catch(e){setError(getSupabaseError(e))}finally{setBusy(false)}
  }
  if(profile.error)return <p className="form-error">{uiError(getSupabaseError(profile.error))}</p>
  if(!profile.data)return <SkeletonCard lines={3}/>
  return <section className="panel"><div className="section-heading"><h2>{tr("My details")}</h2>{!editing&&<button className="secondary" onClick={()=>{setEditing(true);setMessage('')}}>{tr("Edit details")}</button>}</div>
    {message&&<p className="form-success">{tr(message)}</p>}
    {!editing?<dl className="lodge-details-readonly">{[[tr("Full name"),profile.data.full_name],[tr("Phone"),profile.data.phone],[tr("Email"),profile.data.email]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value||'—'}</dd></div>)}</dl>:<form className="form-stack" onSubmit={save}><div className="form-grid"><TextField name="name" label={tr("Full name")} defaultValue={profile.data.full_name??''} required minLength={2} maxLength={120}/><TextField name="phone" label={tr("Phone")} defaultValue={profile.data.phone??''} maxLength={32}/></div>{error&&<p className="form-error">{uiError(error)}</p>}<div className="guest-inline"><SubmitButton busy={busy} idle={tr("Save changes")} pending={tr("Saving…")}/><button type="button" className="secondary" disabled={busy} onClick={()=>{setEditing(false);setError('')}}>{tr("Cancel")}</button></div></form>}
  </section>
}
