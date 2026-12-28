import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { ArrowDownToLine, ArrowUpFromLine, BedDouble, CalendarClock, Check, CheckCircle2, ChevronDown, ClipboardList, Clock3, History, QrCode, RefreshCw, Search, UserRound, UsersRound, WalletCards, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { isSwahili, localizeCountry, tr, uiError, useUiLanguage } from '../../lib/i18n'
import { supabase, getSupabaseError } from '../../lib/supabase'
import { formatTZS } from '../../lib/money'
import { SkeletonCard } from '../../components/Skeleton'
import { GuestQRPanel } from './GuestOperations'

type CompanionDetails = { full_name:string; phone?:string|null; gender?:string|null; nationality?:string|null; citizenship_iso?:string|null; relationship?:string|null }
type Identity = { full_name?:string|null; guest?:string|null; phone?:string|null; id_type?:string|null; id_number?:string|null; id_masked?:string|null; citizenship_iso?:string|null; nationality?:string|null; residence_iso?:string|null; residence?:string|null; region?:string|null; district?:string|null; council?:string|null; ward?:string|null; email?:string|null; purpose?:string|null; gender?:string|null; companion?:CompanionDetails|null }
type Stay = Identity & { guest:string; room:string; nights:number; rate:number; guest_count:number; check_in:string; expected_out:string; check_out:string|null; booked:number; paid:number; balance:number; companions:CompanionDetails[] }
type Checkin = {id:string;guest_reference?:string|null;created_at:string;room:string;rate:number;companion_rate?:number;nights:number;details:Identity}
type Payment = {id:string;guest_reference?:string|null;created_at:string;guest:string;room:string;amount:number;method:string;reference:string|null;stay?:Stay|null}
type Checkout = {id:string;guest_reference?:string|null;created_at:string;guest:string;room:string;balance:number;payment_pending:boolean;stay?:Stay|null}
type Kind = 'checkin'|'payment'|'checkout'
type Activity = {id:string;kind:Kind;status:'APPROVED'|'DECLINED'|'EXPIRED';created_at:string;reviewed_at:string;guest_reference?:string|null;room:string;amount:number|null;method:string|null;reference:string|null;receipt_code:string|null;stay:Stay|null}
type Inbox = {checkins:Checkin[];payments:Payment[];checkouts:Checkout[];history:Activity[]}
type Tab = Kind|'history'
const money=(v:number)=>formatTZS(Number(v)*100)
const dateTime=(v:string)=>new Intl.DateTimeFormat(isSwahili()?'sw-TZ':'en-TZ',{timeZone:'Africa/Dar_es_Salaam',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(v))
const country=(iso?:string|null,fallback?:string|null)=>iso?localizeCountry(iso,fallback||iso):fallback||'—'
const nameInitials=(name:string)=>name.trim().split(/\s+/).filter(Boolean).slice(0,2).map(n=>n[0].toUpperCase()).join('')
const eventKey=(a:Activity)=>a.kind+':'+a.id
const kindLabels:Record<Kind,string>={checkin:'Check-in request',payment:'Payment request',checkout:'Checkout request'}
const statusLabels:Record<Activity['status'],string>={APPROVED:'Approved',DECLINED:'Declined',EXPIRED:'Expired'}

function DetailGrid({items,columns=2}:{items:{label:string;value:ReactNode;wide?:boolean}[];columns?:2|3}){
  return <dl className={'inbox-details inbox-columns-'+columns}>{items.map((item,i)=><div key={i} className={item.wide?'inbox-detail-wide':''}><dt>{tr(item.label)}</dt><dd>{item.value==null||item.value===''?'—':item.value}</dd></div>)}</dl>
}
function GuestIdentity({guest}:{guest:Identity}){
  const address=[guest.region,guest.district,guest.council,guest.ward].filter(Boolean).join(' · ')
  return <section className="inbox-identity"><h4><UserRound size={17}/>{tr("Guest details")}</h4>
    <DetailGrid items={[
      {label:'Full name',value:guest.full_name||guest.guest},
      {label:'Phone',value:guest.phone},
      {label:'ID type',value:guest.id_type?tr(guest.id_type):null},
      {label:guest.id_number?'ID number':'ID number (masked)',value:guest.id_number||guest.id_masked},
      {label:'Nationality',value:country(guest.citizenship_iso,guest.nationality)},
      {label:'Country of residence',value:country(guest.residence_iso,guest.residence)},
      ...(guest.gender?[{label:'Gender',value:tr(guest.gender)}]:[]),
      ...(guest.email?[{label:'Email',value:guest.email}]:[]),
      ...(address?[{label:'Address',value:address,wide:true}]:[]),
      ...(guest.purpose?[{label:'Visit purpose',value:tr(guest.purpose),wide:true}]:[])
    ]}/>
  </section>
}
function Companions({guests}:{guests:CompanionDetails[]}){
  if(!guests.length)return null
  return <section className="inbox-companions"><h4><UsersRound size={17}/>{tr("Accompanying guests")} <span>{guests.length}</span></h4>
    {guests.map((g,i)=><div key={i} className="inbox-companion"><DetailGrid columns={3} items={[
      {label:'Full name',value:g.full_name},{label:'Phone',value:g.phone},{label:'Gender',value:g.gender?tr(g.gender):null},
      {label:'Nationality',value:country(g.citizenship_iso,g.nationality)},{label:'Relationship',value:g.relationship?tr(g.relationship):null}
    ]}/></div>)}
  </section>
}
function PersonHeading({name,room,reference,created,children}:{name:string|null;room:string;reference?:string|null;created:string;children?:ReactNode}){
  return <div className="inbox-person-heading"><div className="inbox-person">
    <div className="inbox-avatar" aria-hidden="true">{name?nameInitials(name):<UserRound size={22}/>}</div>
    <div className="inbox-person-text"><h3>{name||tr("Guest details unavailable")}</h3>
      <div className="inbox-person-meta"><span><BedDouble size={15}/>{tr("Room")} {room}</span>{reference&&<span className="inbox-reference"><span>{tr("Guest ID")}</span><code>{reference}</code></span>}</div>
      <p className="inbox-request-time"><Clock3 size={14}/>{dateTime(created)}</p>
    </div></div><div className="inbox-heading-aside">{children}</div></div>
}
function StateBadge({state}:{state:'pending'|'approved'|'declined'|'expired'|'staying'|'out'}){
  const labels={pending:'Pending',approved:'Approved',declined:'Declined',expired:'Expired',staying:'Active stay',out:'Checked out'}
  const tone=state==='approved'||state==='staying'?'positive':state==='declined'?'negative':state==='pending'?'warning':'neutral'
  return <span className="status-pill inbox-status" data-tone={tone}>{tr(labels[state])}</span>
}
function StayFacts({stay}:{stay:Stay}){
  return <section className="inbox-stay"><h4><CalendarClock size={17}/>{tr("Stay details")}</h4>
    <DetailGrid items={[
      {label:'Room',value:stay.room},{label:'Guests on check-in',value:String(stay.guest_count)},{label:'Nights',value:String(stay.nights)},{label:'Nightly rate',value:money(stay.rate)},
      {label:'Check-in',value:dateTime(stay.check_in),wide:true},
      {label:stay.check_out?'Checked out':'Expected checkout',value:dateTime(stay.check_out||stay.expected_out),wide:true}
    ]}/>
    <div className="inbox-money-grid"><div><span>{tr("Total cost")}</span><strong>{money(stay.booked)}</strong></div><div><span>{tr("Paid")}</span><strong>{money(stay.paid)}</strong></div><div className={stay.balance>0?'inbox-due':''}><span>{tr("Balance")}</span><strong>{money(stay.balance)}</strong></div></div>
  </section>
}
function ReviewedDetails({stay}:{stay:Stay}){
  return <><div className="inbox-detail-layout"><GuestIdentity guest={stay}/><StayFacts stay={stay}/></div><Companions guests={stay.companions||[]}/></>
}
function CheckinCard({item,busy,onReview}:{item:Checkin;busy:boolean;onReview:(approve:boolean)=>void}){
  const count=item.details.companion?2:1
  const rate=Number(item.rate),extra=Number(item.companion_rate||0)
  return <article className="inbox-card">
    <PersonHeading name={item.details.full_name||null} room={item.room} reference={item.guest_reference} created={item.created_at}><StateBadge state="pending"/></PersonHeading>
    <div className="inbox-detail-layout"><GuestIdentity guest={item.details}/>
      <section className="inbox-stay"><h4><BedDouble size={17}/>{tr("Requested stay")}</h4>
        <DetailGrid items={[{label:'Room',value:item.room},{label:'Number of guests',value:String(count)},{label:'Nights',value:String(item.nights)},{label:'Nightly rate',value:money(rate)},...(extra?[{label:'Extra guest charge',value:money(extra)+' / '+tr("Night")}]:[])]}/>
        <div className="inbox-total"><span>{tr("Total cost")}</span><strong>{money((rate+extra)*item.nights)}</strong></div>
      </section></div>
    <Companions guests={item.details.companion?[item.details.companion]:[]}/>
    <div className="inbox-actions"><button className="secondary inbox-decline" disabled={busy} onClick={()=>onReview(false)}><X size={17}/>{tr("Decline")}</button><button className="primary" disabled={busy} onClick={()=>onReview(true)}><Check size={17}/>{tr("Approve check-in")}</button></div>
  </article>
}
function PaymentCard({item,busy,onReview}:{item:Payment;busy:boolean;onReview:(approve:boolean)=>void}){
  return <article className="inbox-card">
    <PersonHeading name={item.guest} room={item.room} reference={item.guest_reference} created={item.created_at}><StateBadge state="pending"/><strong className="inbox-header-money">{money(item.amount)}</strong></PersonHeading>
    <div className="inbox-payment-info"><DetailGrid columns={3} items={[{label:'Payment method',value:tr(item.method)},{label:'Transaction reference',value:item.reference||tr("Cash — verify funds in person")},{label:'Amount submitted',value:money(item.amount)}]}/></div>
    {item.stay&&<ReviewedDetails stay={item.stay}/>}
    <p className="inbox-warning">{tr("Confirm actual funds received. Guest submissions are not payment-provider verification.")}</p>
    <div className="inbox-actions"><button className="secondary inbox-decline" disabled={busy} onClick={()=>onReview(false)}><X size={17}/>{tr("Decline")}</button><button className="primary" disabled={busy} onClick={()=>onReview(true)}><Check size={17}/>{tr("Verify & issue receipt")}</button></div>
  </article>
}
function CheckoutCard({item,busy,onReview}:{item:Checkout;busy:boolean;onReview:()=>void}){
  const blocked=Number(item.balance)>0||item.payment_pending
  return <article className="inbox-card">
    <PersonHeading name={item.guest} room={item.room} reference={item.guest_reference} created={item.created_at}><StateBadge state="pending"/><strong className="inbox-header-money">{tr("Balance")} {money(item.balance)}</strong></PersonHeading>
    {item.stay&&<ReviewedDetails stay={item.stay}/>}
    {blocked&&<p className="inbox-warning">{tr("Settle the balance and review submitted payments first.")}</p>}
    <div className="inbox-actions"><button className="primary" disabled={busy||blocked} onClick={onReview}><Check size={17}/>{tr("Approve checkout")}</button></div>
  </article>
}
function ActivityCard({item,expanded,onToggle}:{item:Activity;expanded:boolean;onToggle:()=>void}){
  const name=item.stay?.guest||null
  const status=item.status.toLowerCase() as 'approved'|'declined'|'expired'
  return <article className={'inbox-card inbox-activity'+(expanded?' inbox-activity-open':'')}>
    <div className="inbox-activity-type"><span>{tr(kindLabels[item.kind])}</span><small>{tr(item.status==="EXPIRED"?"Expired":"Reviewed")} {dateTime(item.reviewed_at)}</small></div>
    <PersonHeading name={name} room={item.room} reference={item.guest_reference} created={item.created_at}>
      <StateBadge state={status}/>{item.stay&&<StateBadge state={item.stay.check_out?'out':'staying'}/>}
    </PersonHeading>
    {item.stay&&<div className="inbox-activity-summary"><span>{tr("Total cost")} <strong>{money(item.stay.booked)}</strong></span><span>{tr("Paid")} <strong>{money(item.stay.paid)}</strong></span><span>{tr("Balance")} <strong>{money(item.stay.balance)}</strong></span></div>}
    {item.kind==='payment'&&<div className="inbox-payment-info"><DetailGrid columns={3} items={[{label:'Payment amount',value:item.amount==null?null:money(item.amount)},{label:'Payment method',value:item.method?tr(item.method):null},{label:'Transaction reference',value:item.reference},{label:'Receipt number',value:item.receipt_code}]}/></div>}
    {item.stay?<button type="button" className="inbox-expand" aria-expanded={expanded} onClick={onToggle}>{tr(expanded?"Hide guest details":"View guest details")}<ChevronDown size={18} className={expanded?'inbox-chevron-open':''}/></button>:<p className="inbox-history-note">{tr("Personal details are not retained here for declined or expired requests.")}</p>}
    {expanded&&item.stay&&<ReviewedDetails stay={item.stay}/>}
  </article>
}
const normal=(s:unknown)=>String(s??'').toLocaleLowerCase().trim()
function matches(term:string,...fields:unknown[]) {return !term||fields.some(f=>normal(f).includes(term))}
export function GuestRequestInbox({lodgeId,owner=false}:{lodgeId:string;owner?:boolean}){
  useUiLanguage()
  const client=useQueryClient()
  const [params,setParams]=useSearchParams()
  const qrOpen=params.get('qr')==='1'
  const toggleQR=()=>{
    const next=new URLSearchParams(params)
    if(qrOpen)next.delete('qr')
    else next.set('qr','1')
    setParams(next,{replace:true})
  }
  const queue=useQuery({queryKey:['guest-inbox-detail',lodgeId],enabled:Boolean(supabase&&lodgeId),refetchInterval:5000,retry:false,queryFn:async()=>{
    const {data,error}=await supabase!.rpc('reception_guest_inbox_v3',{p_lodge:lodgeId,p_limit:50});if(error)throw error;return data as unknown as Inbox
  }})
  const [selected,setSelected]=useState<Tab|null>(null)
  const [expanded,setExpanded]=useState<string|null|undefined>(undefined)
  const [search,setSearch]=useState('')
  const [busy,setBusy]=useState('')
  const [error,setError]=useState('')
  const [message,setMessage]=useState('')
  const checkins=queue.data?.checkins??[],payments=queue.data?.payments??[],checkouts=queue.data?.checkouts??[],history=queue.data?.history??[]
  const pending=checkins.length+payments.length+checkouts.length
  const tab=selected??(checkins.length?'checkin':payments.length?'payment':checkouts.length?'checkout':'history')
  const term=normal(search)
  const checks=checkins.filter(r=>matches(term,r.details.full_name,r.guest_reference,r.room,r.details.phone))
  const claims=payments.filter(r=>matches(term,r.guest,r.guest_reference,r.room,r.stay?.phone,r.reference))
  const outs=checkouts.filter(r=>matches(term,r.guest,r.guest_reference,r.room,r.stay?.phone))
  const activities=history.filter(r=>matches(term,r.stay?.guest,r.guest_reference,r.room,r.stay?.phone,tr(kindLabels[r.kind]),tr(statusLabels[r.status]),r.reference))
  const autoExpanded=history.find(r=>r.stay)
  const openKey=expanded===undefined&&autoExpanded?eventKey(autoExpanded):expanded
  const config=[
    {id:'checkin' as const,label:'Check-in requests',count:checkins.length,shown:checks.length,icon:ArrowDownToLine,empty:'No pending check-ins.'},
    {id:'payment' as const,label:'Payment verification',count:payments.length,shown:claims.length,icon:WalletCards,empty:'No payments waiting for verification.'},
    {id:'checkout' as const,label:'Checkout requests',count:checkouts.length,shown:outs.length,icon:ArrowUpFromLine,empty:'No checkout requests.'},
    {id:'history' as const,label:'Request history',count:history.length,shown:activities.length,icon:History,empty:'No reviewed guest requests yet.'}
  ]
  const current=config.find(c=>c.id===tab)!
  async function review(kind:Kind,id:string,approve=true){
    if(!supabase||busy||queue.isError)return
    if(approve&&kind==='payment'&&!window.confirm(tr("Confirm that the actual money has been received and the transaction reference has been verified. This records payment and issues an internal receipt.")))return
    if(approve&&kind==='checkin'&&!window.confirm(tr("Confirm the guest identity and room assignment before approving check-in.")))return
    if(!approve&&!window.confirm(tr("Decline this guest request?")))return
    setBusy(kind+':'+id);setError('');setMessage('')
    try{
      const res=kind==='checkin'?await supabase.rpc('reception_review_guest_checkin',{p_request:id,p_approve:approve}):kind==='payment'?await supabase.rpc('reception_review_guest_payment',{p_claim:id,p_approve:approve}):await supabase.rpc('reception_approve_guest_checkout',{p_request:id})
      if(res.error)throw res.error
      setMessage(approve?kind==='payment'?'Payment recorded and receipt issued.':kind==='checkin'?'Guest checked in.':'Checkout completed.':'Request declined.')
      setSelected('history');setExpanded(kind+':'+id);setSearch('')
      await client.invalidateQueries()
    }catch(e){setError(getSupabaseError(e))}finally{setBusy('')}
  }
  const actionBusy=Boolean(busy)||queue.isError
  return <div className="guest-inbox-page">
    <div className="inbox-toolbar"><div className="inbox-live"><span className={queue.isError?'inbox-live-dot inbox-live-error':'inbox-live-dot'} aria-hidden="true"/><div><strong>{queue.isError?tr("Connection interrupted"):queue.isPending?tr("Loading…"):pending>0?(isSwahili()?'Maombi '+pending+' yanasubiri':pending+' requests waiting'):tr("No pending requests")}</strong>{queue.dataUpdatedAt>0&&<small>{tr("Last updated")} {new Date(queue.dataUpdatedAt).toLocaleTimeString(isSwahili()?'sw-TZ':'en-TZ',{timeZone:'Africa/Dar_es_Salaam',hour:'2-digit',minute:'2-digit',second:'2-digit'})}</small>}</div></div><div className="inbox-toolbar-actions"><button type="button" className="secondary" aria-expanded={qrOpen} aria-controls="guest-qr-settings" onClick={toggleQR}><QrCode size={17}/>{tr(qrOpen?"Hide guest QR":"Guest QR")}<ChevronDown size={16} className={qrOpen?'inbox-chevron-open':''}/></button><button className="secondary" disabled={queue.isFetching} onClick={()=>void queue.refetch()}><RefreshCw size={16} className={queue.isFetching?'inbox-spin':''}/>{tr(queue.isFetching?"Updating…":"Refresh")}</button></div></div>
    <div id="guest-qr-settings" hidden={!qrOpen}>{qrOpen&&<GuestQRPanel lodgeId={lodgeId} owner={owner}/>}</div>
    {queue.error&&<p className="form-error" role="alert">{tr(queue.data?"Connection interrupted. Showing last received data.":"Could not refresh the guest requests.")} {uiError(getSupabaseError(queue.error))}</p>}
    {error&&<p className="form-error" role="alert">{uiError(error)}</p>}
    {message&&<div className="inbox-success" role="status"><CheckCircle2 size={20}/><span>{tr(message)}</span><button type="button" className="inbox-dismiss" aria-label={tr("Dismiss")} onClick={()=>setMessage('')}><X size={17}/></button></div>}
    {queue.isPending?<SkeletonCard lines={5}/>:queue.data&&<>
      <div className="inbox-tabs" role="group" aria-label={tr("Guest requests")}>{config.map(c=><button key={c.id} type="button" className={'inbox-tab'+(tab===c.id?' inbox-tab-active':'')} aria-pressed={tab===c.id} disabled={!!busy} onClick={()=>{setSelected(c.id);setSearch('')}}><span className="inbox-tab-icon"><c.icon size={21}/></span><span className="inbox-tab-copy"><span>{tr(c.label)}</span><strong>{c.count}</strong></span>{c.id!=='history'&&c.count>0&&<span className="inbox-tab-pending" aria-hidden="true"/>}</button>)}</div>
      <section className="inbox-section" aria-label={tr(current.label)}><div className="inbox-section-heading"><div><h2>{tr(current.label)}</h2><small>{tab==='history'?tr("Latest 50 reviewed requests"):tr("Waiting for your review")}</small></div>
        <label className="inbox-search"><Search size={17}/><input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder={tr("Search name, guest ID or room")} aria-label={tr("Search guest requests")}/></label></div>
        {current.shown===0?<div className="inbox-empty"><div className="inbox-empty-icon">{term?<Search size={27}/>:tab==='history'?<History size={27}/>:<ClipboardList size={27}/>}</div><h3>{tr(term?"No matching guests":current.empty)}</h3>{term?<button className="secondary" onClick={()=>setSearch('')}>{tr("Clear search")}</button>:tab!=='history'&&history.length>0?<button className="secondary" onClick={()=>setSelected('history')}>{tr("View request history")}</button>:null}</div>:
        <div className="inbox-card-list">
          {tab==='checkin'&&checks.map(r=><CheckinCard key={r.id} item={r} busy={actionBusy} onReview={approve=>void review('checkin',r.id,approve)}/>)}
          {tab==='payment'&&claims.map(r=><PaymentCard key={r.id} item={r} busy={actionBusy} onReview={approve=>void review('payment',r.id,approve)}/>)}
          {tab==='checkout'&&outs.map(r=><CheckoutCard key={r.id} item={r} busy={actionBusy} onReview={()=>void review('checkout',r.id)}/>)}
          {tab==='history'&&activities.map(r=><ActivityCard key={eventKey(r)} item={r} expanded={openKey===eventKey(r)} onToggle={()=>setExpanded(openKey===eventKey(r)?null:eventKey(r))}/>)}
        </div>}
      </section>
    </>}
  </div>
}
