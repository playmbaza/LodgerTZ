import { tr, useUiLanguage, isSwahili, uiError } from "../../lib/i18n"
import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { QrCode, Download, Copy, ExternalLink, BellRing } from 'lucide-react'
import QRCode from 'qrcode'
import { supabase, getSupabaseError } from '../../lib/supabase'
import { SkeletonCard } from '../../components/Skeleton'
import type { Companion } from '../../lib/companion'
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
export { GuestRequestInbox as GuestInbox } from './GuestRequestInbox'
