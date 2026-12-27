import { tr, useUiLanguage, localizeCountry, isSwahili, uiError } from "../../lib/i18n"
import { Brand, SiteFooter, LanguageSwitch } from '../../components/Brand'
import { useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, BedDouble, CheckCircle2, ClipboardCheck, Copy, Download, LogOut, ReceiptText, RefreshCw, Wallet } from 'lucide-react'
import { getSupabaseError, supabase } from '../../lib/supabase'
import { countryCodeOptions } from '../../lib/countries'
import { formatTZS } from '../../lib/money'
import { TextField, SubmitButton } from '../../components/FormField'
import { SkeletonCard } from '../../components/Skeleton'
import { generateGuestAccessCode, guestAccessToUUID } from '../../lib/guestCode'
import { CompanionFields } from '../../components/CompanionFields'
import { emptyCompanion, cleanCompanion, companionError, normalizeGuestPhone, type Companion } from '../../lib/companion'

type Room = { id: string; number: string; type: string; rate: number; max_occupancy: number; additional_guest_charge: number }
type Catalog = { name: string; enabled: boolean; rooms: Room[] }
type Details = { foreigner: boolean; companion?: Companion; full_name: string; phone: string; id_type: string; id_number: string; citizenship_iso: string; residence_iso: string; region: string; district: string; council: string; ward: string; email: string; purpose: string }
type Receipt = { code: string; date: string; amount: number; method: string; guest: string; room: string; paid: number; balance: number }
type StayStatus = { guest_reference?:string; status: 'PENDING'|'APPROVED'|'DECLINED'|'EXPIRED'|'CHECKED_OUT'; room?: string; nights: number; booked: number; paid: number; balance: number; checkout_requested: boolean; payment_pending: boolean; receipts: Receipt[]; payment_instructions?: string|null }
const methods = ['Cash','M-Pesa','Mixx by Yas','Airtel Money','HaloPesa','Bank transfer','Card']
const money = (v: number) => formatTZS(Number(v)*100)
function useLocations(level: string, parent: string | null, enabled: boolean) {
  return useQuery({ queryKey: ['guest-locations',level,parent], enabled: Boolean(enabled && supabase), retry: false, queryFn: async () => {
    const {data,error}=await supabase!.rpc('guest_location_options',{p_parent:parent,p_level:level}); if(error) throw error; return data
  } })
}
function CountrySelect({ name, label, value, onChange, excludeTZ = false }: {name: string;label: string;value?: string;onChange?: (v:string)=>void;excludeTZ?: boolean}) {
  useUiLanguage()
  return <label className="guest-field">{label}<select name={name} value={value} onChange={e=>onChange?.(e.target.value)} defaultValue={value===undefined?'':undefined} required><option value="">{tr("Select country")}</option>{countryCodeOptions.filter(c=>!excludeTZ||c.code!=='TZ').map(c=><option key={c.code} value={c.code}>{localizeCountry(c.code,c.name)}</option>)}</select></label>
}
function LocationSelect({label,rows,value,onChange,disabled,optional}: {label:string;rows:{id:string;name:string}[];value:string;onChange:(v:string)=>void;disabled?:boolean;optional?:boolean}) {
  useUiLanguage()
  return <label className="guest-field">{label}<select value={value} onChange={e=>onChange(e.target.value)} disabled={disabled} required={!optional}><option value="">{optional?tr("Not specified"):tr("Select ")+label.toLowerCase()}</option>{rows.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
}
function saveText(title: string, body: string) {
  const url=URL.createObjectURL(new Blob([body],{type:'text/plain;charset=utf-8'}))
  const a=document.createElement('a'); a.href=url;a.download=title;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
}
async function receiptPDF(lodge: string,r: Receipt) {
  const { jsPDF } = await import('jspdf')
  const doc=new jsPDF({unit:'mm',format:'a4'})
  doc.setTextColor(13,61,54);doc.setFontSize(19);doc.text(tr('PAYMENT RECEIPT'),12,17)
  doc.setFontSize(12);doc.setTextColor(25,25,25)
  const lines=[
    ['Lodge',lodge],['Receipt',r.code],['Issued',new Date(r.date).toLocaleString(isSwahili()?'sw-TZ':'en-GB',{timeZone:'Africa/Dar_es_Salaam'})],
    ['Guest',r.guest||'Guest'],['Room',r.room||'—'],['Amount received',money(r.amount)],['Method',tr(r.method)],
    ['Total paid at issuance',money(r.paid)],['Balance at issuance',money(r.balance)]
  ];let y=29
  for(const [title,value] of lines){doc.setFont('helvetica','bold');doc.text(tr(title),12,y);doc.setFont('helvetica','normal');const wrapped=doc.splitTextToSize(Array.from(String(value),c=>c.charCodeAt(0)<32||c.charCodeAt(0)===127?' ':c).join(''),122);doc.text(wrapped,12,y+6);y+=Math.max(15,wrapped.length*5+10)}
  doc.setFontSize(9);doc.setTextColor(90,90,90);doc.text(doc.splitTextToSize(tr('Internal payment receipt — not an official fiscal receipt. Confirmed and issued by lodge reception.'),122),12,y+4)
  doc.save('LodgeLedger-receipt-'+r.code.replace(/[^a-zA-Z0-9-]/g,'').slice(0,60)+'.pdf')
}

export function GuestSelfService({ lodgeIdOverride, initialCode, initialReference, initialAccessCode, onReturnHome }: { lodgeIdOverride?: string; initialCode?: string; initialReference?: string; initialAccessCode?: string; onReturnHome?: () => void } = {}) {
  useUiLanguage()
  const {lodgeId: routeLodgeId=''}=useParams()
  const lodgeId=lodgeIdOverride ?? routeLodgeId
  const navigate=useNavigate()
  const [mode,setMode]=useState<'details'|'rooms'|'stay'>(initialCode ? 'stay' : 'details')
  const [details,setDetails]=useState<Details|null>(null)
  const [nights,setNights]=useState(1)
  const [selected,setSelected]=useState<string>('')
  const accessRef=useRef(generateGuestAccessCode())
  const [reference,setReference]=useState(initialReference??'')
  const accessCode=initialAccessCode??(initialCode||accessRef.current)
  const [code,setCode]=useState(initialCode ?? '')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [copied,setCopied]=useState(false)
  const catalog=useQuery({queryKey:['guest-catalog',lodgeId,nights],enabled:Boolean(supabase&&lodgeId),retry:false,queryFn:async()=>{
    const {data,error}=await supabase!.rpc('guest_lodge_catalog',{p_lodge:lodgeId,p_nights:nights});if(error)throw error;return data as Catalog
  }})
  const stay=useQuery({queryKey:['guest-stay-status',lodgeId,code],enabled:Boolean(supabase&&mode==='stay'&&code),retry:false,refetchInterval:5000,queryFn:async()=>{
    const {data,error}=await supabase!.rpc('guest_stay_status_v2',{p_lodge:lodgeId,p_code:code});if(error)throw error;return data as StayStatus
  }})
  const lodge=catalog.data?.name??tr('Lodge guest service')
  const eligibleRooms = (catalog.data?.rooms ?? []).filter(room => !details?.companion || room.max_occupancy >= 2)
  const nightlyRate = (room: Room) => room.rate + (details?.companion ? room.additional_guest_charge : 0)
  function choose(next: typeof mode){setError('');setCopied(false);setMode(next)}
  function goHome(){if(onReturnHome)onReturnHome();else navigate('/')}
  async function requestCheckin(){
    const room=eligibleRooms.find(r=>r.id===selected)
    if(!supabase||!details||!room||busy)return
    setBusy(true);setError('')
    try {
      const privateUUID=await guestAccessToUUID(accessRef.current)
      const {data,error}=await supabase.rpc('guest_submit_checkin_v2',{p_lodge:lodgeId,p_code:privateUUID,p_room:room.id,p_nights:nights,p_rate:room.rate,p_details:{...details, ...(details.companion ? {companion_rate:room.additional_guest_charge}: {})}})
      if(error)throw error
      if(!data)throw new Error('Check-in ID was not returned. Retry with the same details.')
      setReference(data);setCode(privateUUID);setDetails(null);choose('stay')
    }catch(e){setError(getSupabaseError(e));void catalog.refetch()}finally{setBusy(false)}
  }
  const lodgeName=catalog.data?.name
  return <main className="guest-flow">
    <header className="guest-brand"><Link to="/" className="guest-brand-link" aria-label={tr("LodgeLedger home")}><Brand /></Link><LanguageSwitch /></header>
    <section className="guest-card-shell">
      {catalog.isPending&&supabase&&mode==='details'?<SkeletonCard lines={4}/>:<>
      <div className="guest-intro">
        <button type="button" className="guest-back" onClick={()=>mode==='rooms'?choose('details'):goHome()}><ArrowLeft size={17}/>{" " + tr("Back")}</button>
        <span className="guest-lodge-name">{lodgeName??tr("Guest services")}</span>
        <h1>{mode==='details'?tr("Your details"):mode==='rooms'?tr("Choose your room"):tr("Your guest request")}</h1>
        {(mode==='details'||mode==='rooms')&&<div className="guest-step"><span>{mode==='details'?tr("Step 1 of 2"):tr("Step 2 of 2")}</span><span className="guest-step-track" aria-hidden="true"><span style={{width:mode==='details'?'50%':'100%'}} /></span></div>}
      </div>
      {!supabase&&<p className="form-error" role="alert">{tr("Guest services are not configured. Please visit reception.")}</p>}
      {catalog.error&&<p className="form-error" role="alert">{uiError(getSupabaseError(catalog.error))}</p>}
      {mode==='details'&&!catalog.data?.enabled&&<div className="guest-notice">{tr("Check-in is currently unavailable. Please contact reception or") + " "}<Link to="/guest/check-in">{tr("scan another QR code")}</Link>.</div>}
      {(mode==='rooms'||(mode==='details'&&catalog.data?.enabled))&&<div hidden={mode==='rooms'}><GuestDetailsForm initial={details} onNext={(d)=>{setDetails(d);setSelected('');choose('rooms')}}/></div>}
      {mode==='rooms'&&<>
        <label className="guest-field">{tr("Nights")}<input type="number" min={1} max={365} step={1} value={nights} onChange={e=>{const n=Number(e.target.value);if(Number.isInteger(n)&&n>=1&&n<=365){setNights(n);setSelected('')}}}/></label>
        {catalog.isPending?<SkeletonCard lines={3}/>:eligibleRooms.length===0?<div className="guest-notice">{tr("No suitable rooms available. Change your stay details or contact reception.")}</div>:<div className="guest-room-list">
          {eligibleRooms.map(room=><button type="button" key={room.id} className={'guest-room '+(selected===room.id?'selected':'')} onClick={()=>setSelected(room.id)} aria-pressed={selected===room.id}><BedDouble size={22}/><span><strong>{tr("Room") + " "}{room.number}</strong><small>{room.type}</small></span><span className="room-price">{money(nightlyRate(room))}<small>{tr("per night")}{details?.companion ? tr(" · 2 guests") : ''}</small></span></button>)}
        </div>}
        {selected&&eligibleRooms.some(r=>r.id===selected)&&<div className="guest-total"><span>{tr("Estimated total ·") + " "}{details?.companion ? tr("2 guests · ") : ''}{nights}{" " + tr("night")}{!isSwahili()&&nights!==1?'s':''}</span><strong>{money(nightlyRate(eligibleRooms.find(r=>r.id===selected)!)*nights)}</strong></div>}
        <p className="guest-small">{tr("Room assignment requires reception approval.")}</p>
        <button type="button" className="primary wide" disabled={!selected||busy||!eligibleRooms.some(r=>r.id===selected)} onClick={()=>void requestCheckin()}>{busy?tr("Submitting…"):tr("Complete check-in request")}</button>
      </>}
      {mode==='stay'&&<div className="guest-id-box"><span>{tr("Guest ID")}</span><code>{reference||stay.data?.guest_reference||tr("Loading…")}</code><span>{tr("Private access code")}</span><code>{accessCode}</code><div className="guest-inline">
        <button className="secondary" disabled={!reference&&!stay.data?.guest_reference} onClick={()=>void navigator.clipboard.writeText(tr('Guest ID')+': '+(reference||stay.data?.guest_reference)+' / '+tr('Private access code')+': '+accessCode).then(()=>setCopied(true)).catch(()=>setError('Copy the ID and access code manually.'))}><Copy size={16}/>{copied?tr("Copied"):tr("Copy both")}</button>
        <button className="secondary" disabled={!reference&&!stay.data?.guest_reference} onClick={()=>saveText('LodgeLedger-Guest-ID.txt',lodge+'\n'+tr('Guest ID')+': '+(reference||stay.data?.guest_reference)+'\n'+tr('Private access code')+': '+accessCode+'\n'+tr('Back')+': '+window.location.origin+'/guest/find-stay\n'+tr('Keep the private access code safe.'))}><Download size={16}/>{tr("Save ID")}</button></div>
      </div>}
      {mode==='stay'&&<>{stay.isPending?<SkeletonCard lines={4}/>:stay.error?<><p className="form-error">{uiError(getSupabaseError(stay.error))}</p><button className="secondary wide" onClick={()=>{if(onReturnHome)onReturnHome();navigate('/guest/find-stay')}}>{tr("Enter another guest ID")}</button></>:stay.data&&<>
        <section className={'guest-status '+stay.data.status.toLowerCase()} role="status"><ClipboardCheck size={23}/><div><strong>{stay.data.status==='PENDING'?tr("Waiting for reception"):stay.data.status==='APPROVED'?(stay.data.checkout_requested?tr("Checkout requested"):tr("Check-in approved")):stay.data.status==='CHECKED_OUT'?tr("Checked out"):stay.data.status==='EXPIRED'?tr("Request expired"):tr("Request declined")}</strong><p>{stay.data.status==='PENDING'?tr("Show your ID to reception if needed."):stay.data.status==='DECLINED'||stay.data.status==='EXPIRED'?tr("Please speak to reception or start a new check-in."):stay.data.checkout_requested&&stay.data.status==='APPROVED'?tr("Reception will verify payment and confirm checkout."):stay.data.status==='CHECKED_OUT'?tr("Thank you for staying with us."):tr("Your room is confirmed.")}</p></div></section>

        <GuestStayActions key={code} lodgeId={lodgeId} code={code} lodge={lodge} data={stay.data} refresh={async()=>{await stay.refetch()}}/>
        <button className="secondary wide" onClick={()=>void stay.refetch()} disabled={stay.isFetching}><RefreshCw size={16}/> {stay.isFetching?tr("Refreshing…"):tr("Refresh status")}</button>
        <p className="guest-small">{tr("Keep the private access code safe.")}</p>
      </>}</>}
      {error&&<p className="form-error" role="alert">{uiError(error)}</p>}
      </>}
    </section>
    <SiteFooter guest />
  </main>
}

function GuestDetailsForm({initial,onNext}:{initial:Details|null;onNext:(d:Details)=>void}) {
  useUiLanguage()
  const [foreigner,setForeigner]=useState(initial?.foreigner??false)
  const [origin,setOrigin]=useState(initial?.foreigner?initial.citizenship_iso:'')
  const [residence,setResidence]=useState(initial?.residence_iso??'TZ')
  const [hasCompanion,setHasCompanion]=useState(Boolean(initial?.companion))
  const [companion,setCompanion]=useState(initial?.companion??emptyCompanion())
  const [region,setRegion]=useState('');const [district,setDistrict]=useState('');const [council,setCouncil]=useState('');const [ward,setWard]=useState('')
  const [error,setError]=useState('')
  const tz=residence==='TZ'
  const regions=useLocations('REGION',null,tz);const districts=useLocations('DISTRICT',region||null,tz&&Boolean(region));const councils=useLocations('COUNCIL',district||null,tz&&Boolean(district));const wards=useLocations('WARD',council||null,tz&&Boolean(council))
  const name=(q:{data?:{id:string;name:string}[]},id:string)=>q.data?.find(v=>v.id===id)?.name??''
  const changeResidence=(v:string)=>{setResidence(v);setRegion('');setDistrict('');setCouncil('');setWard('')}
  return <form className="guest-form" onSubmit={e=>{
    e.preventDefault();setError('');const f=new FormData(e.currentTarget);const v=(key:string)=>String(f.get(key)??'').trim();const phone=normalizeGuestPhone(v('phone'))
    if(!/^\+[1-9]\d{6,14}$/.test(phone)){setError('Enter a valid mobile number with country code.');return}
    if(tz&&(!region||!district||!council)){setError('Select your region, district and council.');return}
    const accompanying=hasCompanion?cleanCompanion(companion):undefined
    if(accompanying){const issue=companionError(accompanying);if(issue){setError(issue);return}}
    onNext({foreigner,companion:accompanying,full_name:v('full_name'),phone,id_type:foreigner?'Passport':v('id_type'),id_number:v('id_number'),citizenship_iso:foreigner?origin:'TZ',residence_iso:residence,region:tz?name(regions,region):'',district:tz?name(districts,district):'',council:tz?name(councils,council):'',ward:tz?name(wards,ward):'',email:v('email'),purpose:v('purpose')})
  }}>
    <TextField label={tr("Full name")} name="full_name" required maxLength={200} defaultValue={initial?.full_name} autoComplete="name"/>
    <TextField label={tr("Mobile number")} name="phone" type="tel" required maxLength={25} placeholder="+255…" defaultValue={initial?.phone} autoComplete="tel"/>
    <label className="guest-toggle"><input type="checkbox" checked={foreigner} onChange={e=>{setForeigner(e.target.checked);setOrigin('');changeResidence(e.target.checked?'':'TZ');setError('')}}/>{tr("Foreigner (non-Tanzanian)")}</label>
    {foreigner?<div className="guest-conditional" key="foreign">
      <CountrySelect name="citizenship_iso" label={tr("Country of origin")} value={origin} excludeTZ onChange={v=>{setOrigin(v);changeResidence(v)}}/>
      <TextField label={tr("Passport number")} name="id_number" required maxLength={100} autoComplete="off" defaultValue={initial?.foreigner?initial.id_number:''}/>
      <TextField label={tr("Purpose of visit")} name="purpose" required maxLength={200} defaultValue={initial?.foreigner?initial.purpose:''}/>
    </div>:<div className="guest-conditional" key="local">
      <label className="guest-field">{tr("Identification type")}<select name="id_type" defaultValue={initial&&!initial.foreigner?initial.id_type:'NIDA'} required>{['NIDA','Passport','Voter ID','Driving License'].map(t=><option key={t} value={t}>{tr(t)}</option>)}</select></label>
      <TextField label={tr("ID number")} name="id_number" required maxLength={100} defaultValue={initial&&!initial.foreigner?initial.id_number:''} autoComplete="off"/>
    </div>}
    <CountrySelect name="residence_iso" label={tr("Country of residence")} value={residence} onChange={changeResidence}/>
    {tz&&<><LocationSelect label={tr("Region")} rows={regions.data??[]} value={region} onChange={v=>{setRegion(v);setDistrict('');setCouncil('');setWard('')}} disabled={regions.isPending}/><LocationSelect label={tr("District")} rows={districts.data??[]} value={district} onChange={v=>{setDistrict(v);setCouncil('');setWard('')}} disabled={!region||districts.isPending}/><LocationSelect label={tr("Council")} rows={councils.data??[]} value={council} onChange={v=>{setCouncil(v);setWard('')}} disabled={!district||councils.isPending}/><LocationSelect label={tr("Ward")} rows={wards.data??[]} value={ward} onChange={setWard} disabled={!council||wards.isPending} optional/></>}
    {tz&&(regions.error||districts.error||councils.error||wards.error)&&<p className="form-error">{tr("Could not load locations. Please try again or speak to reception.")}</p>}
    <TextField label={tr("Email (optional)")} name="email" type="email" maxLength={254} defaultValue={initial?.email} autoComplete="email"/>
    <label className="guest-toggle"><input type="checkbox" checked={hasCompanion} onChange={e=>{setHasCompanion(e.target.checked);if(!e.target.checked)setCompanion(emptyCompanion());setError('')}}/>{tr("Staying with another person")}</label>
    {hasCompanion&&<fieldset className="guest-conditional guest-companion"><legend>{tr("Accompanying guest")}</legend><CompanionFields value={companion} onChange={setCompanion}/></fieldset>}
    <label className="guest-consent"><input type="checkbox" required/>{tr("I confirm the information is correct and may be used by the lodge to process our stay.")}</label>
    {error&&<p className="form-error" role="alert">{uiError(error)}</p>}
    <SubmitButton busy={false} idle={tr("Continue to rooms")} pending={tr("Loading…")}/>
  </form>
}

function GuestStayActions({data,lodgeId,code,lodge,refresh}:{data:StayStatus;lodgeId:string;code:string;lodge:string;refresh:()=>Promise<void>}) {
  useUiLanguage()
  const [action,setAction]=useState<'none'|'pay'|'checkout'>('none')
  const [method,setMethod]=useState('Cash')
  const [ref,setRef]=useState('')
  const [amount,setAmount]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [msg,setMsg]=useState('')
  const paymentId=useRef(crypto.randomUUID())
  const begin=(v:'pay'|'checkout')=>{setAction(v);setAmount(String(data.balance));setError('');setMsg('')}
  async function complete(e?:React.FormEvent){
    e?.preventDefault();if(!supabase||busy)return
    setBusy(true);setMsg('');setError('')
    try {
      if(data.balance>0&&!data.payment_pending){
        if(!Number.isSafeInteger(Number(amount))||Number(amount)<=0||Number(amount)>data.balance)throw new Error('Enter a valid payment amount.')
        if(method!=='Cash'&&ref.trim().length<3)throw new Error('Enter your actual transaction reference.')
        const {error}=await supabase.rpc('guest_claim_payment',{p_lodge:lodgeId,p_code:code,p_client_request:paymentId.current,p_amount:Number(amount),p_method:method,p_reference:ref.trim()||null,p_checkout:action==='checkout'})
        if(error)throw error
        paymentId.current=crypto.randomUUID();setMsg('Payment details submitted. Reception must confirm receipt of funds.')
      }else if(action==='checkout'){
        const {error}=await supabase.rpc('guest_request_checkout',{p_lodge:lodgeId,p_code:code});if(error)throw error
        setMsg('Checkout request sent to reception.')
      }
      setAction('none');setRef('');await refresh()
    }catch(e){setError(getSupabaseError(e))}finally{setBusy(false)}
  }
  return <>
    {data.status==='APPROVED'||data.status==='CHECKED_OUT'?<div className="guest-stay-summary"><div><span>{tr("Room")}</span><strong>{data.room}</strong></div><div><span>{tr("Total")}</span><strong>{money(data.booked)}</strong></div><div><span>{tr("Paid")}</span><strong>{money(data.paid)}</strong></div><div><span>{tr("Balance")}</span><strong>{money(data.balance)}</strong></div></div>:null}
    {data.payment_pending&&<div className="guest-notice">{tr("Your payment is awaiting reception verification. A receipt is issued only after approval.")}</div>}
    {data.status==='APPROVED'&&action==='none'&&<div className="guest-actions">
      {data.balance>0&&!data.payment_pending&&<button className="guest-action" onClick={()=>begin('pay')}><Wallet size={22}/><span><strong>{tr("Confirm payment details")}</strong><small>{tr("Submit your completed payment to reception")}</small></span><ArrowRight size={17}/></button>}
      {!data.checkout_requested&&<button className="guest-action primary-action" onClick={()=>begin('checkout')}><LogOut size={22}/><span><strong>{tr("Check out")}</strong><small>{data.balance>0?tr("Confirm your remaining payment"):tr("Request departure approval")}</small></span><ArrowRight size={17}/></button>}
    </div>}
    {data.status==='APPROVED'&&action!=='none'&&<form className="guest-payment-form" onSubmit={e=>void complete(e)}>
      <h2>{action==='checkout'?tr("Confirm checkout"):tr("Confirm payment")}</h2>
      {data.balance>0&&!data.payment_pending?<><p>{tr("Pay the lodge first. This form does not transfer money.")}</p>{data.payment_instructions&&<div className="guest-notice" style={{whiteSpace:'pre-wrap'}}>{data.payment_instructions}</div>}
        <TextField label={tr("Amount paid (TZS)")} type="number" min={1} max={data.balance} step={1} required value={amount} onChange={e=>setAmount(e.target.value)}/>
        <label className="guest-field">{tr("Payment method")}<select value={method} onChange={e=>setMethod(e.target.value)}>{methods.map(m=><option key={m} value={m}>{tr(m)}</option>)}</select></label>
        {method!=='Cash'&&<TextField label={tr("Transaction reference")} required minLength={3} maxLength={120} value={ref} onChange={e=>setRef(e.target.value)}/>}
        <label className="guest-consent"><input type="checkbox" required/>{tr("I confirm I made this payment and understand reception must verify it.")}</label>
      </>:<p>{data.payment_pending?tr("Reception will check your submitted payment before completing checkout."):tr("Your recorded balance is settled. Reception will approve departure.")}</p>}
      <div className="guest-inline"><button type="button" className="secondary" disabled={busy} onClick={()=>setAction('none')}>{tr("Cancel")}</button><SubmitButton busy={busy} idle={action==='checkout'?(data.balance>0&&!data.payment_pending?tr("Send payment & checkout"):tr("Send checkout request")):tr("Submit payment details")} pending={tr("Sending…")} className="primary"/></div>
    </form>}
    {msg&&<p className="form-success" role="status">{msg}</p>}{error&&<p className="form-error" role="alert">{uiError(error)}</p>}
    {data.receipts.length>0&&<section className="guest-receipts"><h2>{tr("Payment receipts")}</h2>{data.receipts.map(r=><div key={r.code} className="guest-receipt"><ReceiptText size={23}/><div><strong>{money(r.amount)}</strong><small>{tr(r.method)} · {new Date(r.date).toLocaleDateString(isSwahili()?'sw-TZ':'en-GB',{timeZone:'Africa/Dar_es_Salaam'})}</small></div><button type="button" className="secondary" onClick={()=>void receiptPDF(lodge,r).catch(e=>setError(getSupabaseError(e)))}><Download size={17}/> PDF</button></div>)}</section>}
    {data.status==='CHECKED_OUT'&&<p className="guest-success"><CheckCircle2 size={20}/>{" " + tr("Checkout confirmed by reception.")}</p>}
  </>
}
