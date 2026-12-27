import { tr, useUiLanguage, isSwahili, uiError } from "../../lib/i18n"
import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { QrCode, Download, Copy, ExternalLink, BellRing, Check, X } from 'lucide-react'
import QRCode from 'qrcode'
import { supabase, getSupabaseError } from '../../lib/supabase'
import { formatTZS } from '../../lib/money'
import { SkeletonCard } from '../../components/Skeleton'
import type { Companion } from '../../lib/companion'
const money=(v:number)=>formatTZS(Number(v)*100)
type Settings={enabled:boolean;name:string;payment_instructions:string|null}
type Checkin={id:string;guest_reference?:string;created_at:string;room:string;rate:number;companion_rate?:number;nights:number;details:{foreigner?:boolean;companion?:Companion;full_name:string;phone:string;id_type:string;id_number:string;citizenship_iso:string;residence_iso:string;region:string;district:string;council:string;ward:string;email:string;purpose:string}}
type Payment={id:string;created_at:string;guest:string;room:string;amount:number;method:string;reference:string|null}
type Checkout={id:string;created_at:string;guest:string;room:string;balance:number;payment_pending:boolean}
type Queue={checkins:Checkin[];payments:Payment[];checkouts:Checkout[]}
const queryKey=(id:string)=>['guest-inbox',id]
function useQueue(lodgeId:string){
  return useQuery({queryKey:queryKey(lodgeId),enabled:Boolean(supabase&&lodgeId),refetchInterval:5000,retry:false,queryFn:async()=>{
    const {data,error}=await supabase!.rpc('reception_guest_queue_v2',{p_lodge:lodgeId});if(error)throw error;return data as Queue
  }})
}
export function GuestQRPanel({lodgeId,owner=false}:{lodgeId:string;owner?:boolean}){
  useUiLanguage()
  const client=useQueryClient()
  const [instructions,setInstructions]=useState<string|null>(null);const [qr,setQR]=useState('');const [error,setError]=useState('');const [busy,setBusy]=useState(false);const [copied,setCopied]=useState(false)
  const url=window.location.origin+'/guest/'+lodgeId
  const settings=useQuery({queryKey:['guest-settings',lodgeId],enabled:Boolean(supabase&&lodgeId),queryFn:async()=>{
    const {data,error}=await supabase!.rpc('guest_access_settings',{p_lodge:lodgeId});if(error)throw error;return data as Settings
  }})
  useEffect(()=>{let alive=true;QRCode.toDataURL(url,{width:420,margin:3,color:{dark:'#12365b',light:'#ffffff'}}).then(v=>{if(alive)setQR(v)}).catch(()=>{if(alive)setError('Could not generate QR code.')});return()=>{alive=false}},[url])
  async function toggle(){
    if(!supabase||!settings.data||busy)return
    setBusy(true);setError('')
    try{const {error}=await supabase.rpc('set_guest_access',{p_lodge:lodgeId,p_enabled:!settings.data.enabled});if(error)throw error;await client.invalidateQueries({queryKey:['guest-settings',lodgeId]})}
    catch(e){setError(getSupabaseError(e))}finally{setBusy(false)}
  }
  async function saveInstructions(e:React.FormEvent){
    e.preventDefault();if(!supabase||busy)return
    setBusy(true);setError('')
    try{const {error}=await supabase.rpc('set_guest_payment_instructions',{p_lodge:lodgeId,p_instructions:instructions??settings.data?.payment_instructions??''});if(error)throw error;setInstructions(null);await client.invalidateQueries({queryKey:['guest-settings',lodgeId]})}
    catch(e){setError(getSupabaseError(e))}finally{setBusy(false)}
  }
  if(settings.isPending)return <SkeletonCard lines={3}/>
  return <article className="panel guest-qr-panel"><div className="section-heading"><div><h2><QrCode size={19}/>{" " + tr("Guest self-service")}</h2><p className="muted-text">{tr("Guests scan this QR code to check in.")}</p></div></div>
    {settings.error?<p className="form-error">{uiError(getSupabaseError(settings.error))}</p>:settings.data&&<>
      <div className="guest-qr-layout"><div className="guest-qr-image">{qr&&<img src={qr} alt={'Scan to open '+settings.data.name+' guest check-in'} width={200} height={200}/>}</div><div><h3>{settings.data.name}</h3><p className="guest-notice">{settings.data.enabled?tr("Guest check-in enabled"):tr("New guest check-ins disabled")}</p>
        {owner&&<button className="primary" disabled={busy} onClick={()=>void toggle()}>{busy?tr("Saving…"):settings.data.enabled?tr("Disable new guest requests"):tr("Enable guest check-in")}</button>}
        <div className="guest-inline"><button className="secondary" onClick={()=>void navigator.clipboard.writeText(url).then(()=>setCopied(true)).catch(()=>setError('Could not copy link. Open it instead.'))}><Copy size={16}/>{copied?tr("Copied"):tr("Copy link")}</button>{qr&&<a className="secondary" href={qr} download="LodgeLedger-guest-QR.png"><Download size={16}/>{" " + tr("QR code")}</a>}<a className="secondary" href={url} target="_blank" rel="noreferrer"><ExternalLink size={16}/>{" " + tr("Open")}</a></div>
        <p className="guest-small">{tr("Existing guest IDs remain valid when check-in is disabled.")}</p>
      </div></div>
      {owner&&<form className="form-stack" onSubmit={e=>void saveInstructions(e)}><label className="guest-field">{tr("Guest payment instructions")}<textarea rows={3} maxLength={500} value={instructions??settings.data.payment_instructions??''} onChange={e=>setInstructions(e.target.value)} placeholder={tr("Optional: lodge merchant payment number or reception cash instructions")} /></label><p className="muted-text">{tr("Never enter a password, PIN or OTP.")}</p><div><button type="submit" className="primary" disabled={busy||instructions===null}>{tr("Save payment instructions")}</button></div></form>}
    </>}{error&&<p className="form-error">{uiError(error)}</p>}</article>
}
export function GuestInboxAlert({lodgeId,owner=false}:{lodgeId:string;owner?:boolean}){
  useUiLanguage()
  const query=useQueue(lodgeId)
  if(query.error&&!query.data)return <Link className="guest-inbox-alert" to={owner?"/owner/guest-requests":"/reception/guest-requests"}>{tr("Could not refresh the guest requests.")} · {tr("Retry")}</Link>
  if(!query.data)return null
  const n=query.data.checkins.length+query.data.payments.length+query.data.checkouts.length
  if(!n)return null
  return <Link className="guest-inbox-alert" to={owner?"/owner/guest-requests":"/reception/guest-requests"}><BellRing size={20}/><span><strong>{isSwahili()?`Maombi ${n} ya wageni yanasubiri`:`${n} guest request${n===1?'':'s'} waiting`}</strong><small>{tr("Open the guest requests inbox")}</small></span></Link>
}
export function GuestInbox({lodgeId,owner=false}:{lodgeId:string;owner?:boolean}){
  useUiLanguage()
  const queue=useQueue(lodgeId);const client=useQueryClient()
  const [busy,setBusy]=useState('');const [error,setError]=useState('');const [message,setMessage]=useState('')
  async function review(kind:'checkin'|'payment'|'checkout',id:string,approve=true){
    if(!supabase||busy)return
    if(approve&&kind==='payment'&&!window.confirm(tr("Confirm that the actual money has been received and the transaction reference has been verified. This records payment and issues an internal receipt.")))return
    if(approve&&kind==='checkin'&&!window.confirm(tr("Confirm the guest identity and room assignment before approving check-in.")))return
    if(!approve&&!window.confirm(tr("Decline this guest request?")))return
    setBusy(id);setError('');setMessage('')
    try{
      const res=kind==='checkin'?await supabase.rpc('reception_review_guest_checkin',{p_request:id,p_approve:approve}):kind==='payment'?await supabase.rpc('reception_review_guest_payment',{p_claim:id,p_approve:approve}):await supabase.rpc('reception_approve_guest_checkout',{p_request:id})
      if(res.error)throw res.error
      setMessage(approve?kind==='payment'?'Payment recorded and receipt issued.':kind==='checkin'?'Guest checked in.':'Checkout completed.': 'Request declined.')
      await client.invalidateQueries()
    }catch(e){setError(getSupabaseError(e))}finally{setBusy('')}
  }
  if(queue.isPending)return <SkeletonCard lines={5}/>
  return <>
    <div className="section-heading"><div><h2>{tr("Guest requests")}</h2>{queue.dataUpdatedAt>0&&<small className="muted-text">{tr("Last updated")} {new Date(queue.dataUpdatedAt).toLocaleTimeString(isSwahili()?"sw-TZ":"en-TZ",{timeZone:"Africa/Dar_es_Salaam",hour:"2-digit",minute:"2-digit",second:"2-digit"})}</small>}</div><div className="guest-inline"><Link className="secondary" to={owner?"/owner/guest-qr":"/reception/guest-qr"}>{tr("Guest QR")}</Link><button className="secondary" onClick={()=>void queue.refetch()} disabled={queue.isFetching}>{tr(queue.isFetching?"Updating…":"Refresh")}</button></div></div>
    {queue.error&&<p className="form-error" role="alert">{tr(queue.data?"Connection interrupted. Showing last received data.":"Could not refresh the guest requests.")} {uiError(getSupabaseError(queue.error))}</p>}{error&&<p className="form-error" role="alert">{uiError(error)}</p>}{message&&<p className="form-success" role="status">{tr(message)}</p>}
    {queue.data&&<div className="guest-queue">
      <section className="panel"><h2>{tr("Check-ins (")}{queue.data.checkins.length})</h2>{queue.data.checkins.length===0&&<p className="muted-text">{tr("No pending check-ins.")}</p>}
        {queue.data.checkins.map(r=><article className="guest-request-card" key={r.id}><div className="guest-request-heading"><div><h3>{r.details.full_name}</h3>{r.guest_reference&&<code>{r.guest_reference}</code>}<p>{tr("Room") + " "}{r.room} · {r.nights}{" " + tr("night(s) ·") + " "}{money((r.rate+(r.companion_rate??0))*r.nights)}{r.details.companion?tr(" · 2 guests"):''}</p></div><span className="status-pill">{tr("Pending")}</span></div>
          <dl><div><dt>{tr("Phone")}</dt><dd>{r.details.phone}</dd></div><div><dt>{tr(r.details.id_type)}</dt><dd>{r.details.id_number}</dd></div><div><dt>{tr("Citizenship / residence")}</dt><dd>{r.details.citizenship_iso} / {r.details.residence_iso}</dd></div><div><dt>{tr("Address")}</dt><dd>{[r.details.region,r.details.district,r.details.council,r.details.ward].filter(Boolean).join(', ')||'—'}</dd></div>{r.details.purpose&&<div><dt>{tr("Visit purpose")}</dt><dd>{r.details.purpose}</dd></div>}</dl>
          {r.details.companion&&<div className="guest-companion"><strong>{tr("Accompanying guest")}</strong><dl><div><dt>{tr("Full name")}</dt><dd>{r.details.companion.full_name}</dd></div><div><dt>{tr("Mobile")}</dt><dd>{r.details.companion.phone||tr("Not provided")}</dd></div><div><dt>{tr("Gender")}</dt><dd>{tr(r.details.companion.gender)}</dd></div><div><dt>{tr("Nationality")}</dt><dd>{r.details.companion.citizenship_iso}</dd></div><div><dt>{tr("Relationship")}</dt><dd>{tr(r.details.companion.relationship)}</dd></div></dl></div>}
          <div className="guest-inline"><button className="primary" disabled={Boolean(busy)} onClick={()=>void review('checkin',r.id)}><Check size={16}/>{tr("Approve check-in")}</button><button className="secondary" disabled={Boolean(busy)} onClick={()=>void review('checkin',r.id,false)}><X size={16}/>{tr("Decline")}</button></div>
        </article>)}
      </section>
      <section className="panel"><h2>{tr("Payment verification (")}{queue.data.payments.length})</h2>{queue.data.payments.length===0&&<p className="muted-text">{tr("No payments waiting for verification.")}</p>}
        {queue.data.payments.map(p=><article className="guest-request-card" key={p.id}><div className="guest-request-heading"><div><h3>{p.guest}</h3><p>{tr("Room") + " "}{p.room} · {tr(p.method)}</p></div><strong>{money(p.amount)}</strong></div><p>{tr("Transaction reference:") + " "}<b>{p.reference??tr("Cash — verify funds in person")}</b></p><div className="guest-notice">{tr("Confirm actual funds received. Guest submissions are not payment-provider verification.")}</div><div className="guest-inline"><button className="primary" disabled={Boolean(busy)} onClick={()=>void review('payment',p.id)}>{tr("Verify & issue receipt")}</button><button className="secondary" disabled={Boolean(busy)} onClick={()=>void review('payment',p.id,false)}>{tr("Decline")}</button></div></article>)}
      </section>
      <section className="panel"><h2>{tr("Checkouts (")}{queue.data.checkouts.length})</h2>{queue.data.checkouts.length===0&&<p className="muted-text">{tr("No checkout requests.")}</p>}
        {queue.data.checkouts.map(o=><article className="guest-request-card" key={o.id}><div className="guest-request-heading"><div><h3>{o.guest}</h3><p>{tr("Room") + " "}{o.room}</p></div><strong>{tr("Balance") + " "}{money(o.balance)}</strong></div>{(o.balance>0||o.payment_pending)&&<p className="guest-notice">{tr("Settle the balance and review submitted payments first.")}</p>}<button className="primary" disabled={Boolean(busy)||o.balance>0||o.payment_pending} onClick={()=>void review('checkout',o.id)}>{tr("Approve checkout")}</button></article>)}
      </section>
    </div>}
  </>
}
