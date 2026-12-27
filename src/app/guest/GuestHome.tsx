import { tr, useUiLanguage, uiError } from "../../lib/i18n"
import { Brand, SiteFooter, LanguageSwitch } from '../../components/Brand'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Building2, LogOut, QrCode } from 'lucide-react'
import { getSupabaseError, supabase } from '../../lib/supabase'
import { TextField, SubmitButton } from '../../components/FormField'
import { GuestSelfService } from './GuestSelfService'
import { GuestQRScanner } from './GuestQRScanner'
import { guestAccessToUUID, isGuestCode, isGuestReference } from '../../lib/guestCode'

export function GuestHome({ action = 'home' }: { action?: 'home' | 'checkin' | 'lookup' }) {
  useUiLanguage()
  const navigate = useNavigate()
  const [guestId, setGuestId] = useState('')
  const [accessCode,setAccessCode]=useState('')
  const [resolved, setResolved] = useState<{ lodgeId: string; code: string; reference?:string; accessCode:string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const findStay = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase || busy) return
    setError('')
    const input=guestId.trim().replace(/^GUEST[- ]/i,'')
    const legacy=isGuestCode(input)
    if(!legacy&&!isGuestReference(input)){setError('Enter the guest ID shown at check-in.');return}
    setBusy(true)
    try {
      const code=await guestAccessToUUID(legacy?input:accessCode)
      const {data,error}=legacy?await supabase.rpc('guest_find_stay_lodge',{p_code:code}):
        await supabase.rpc('guest_find_stay_lodge_v2',{p_reference:input.toUpperCase(),p_code:code})
      if(error)throw error
      if(!data)throw new Error('Guest ID or private access code not found. Contact reception.')
      setResolved({lodgeId:data,code,reference:legacy?undefined:input.toUpperCase(),accessCode:legacy?input:accessCode.trim().toUpperCase()})
    } catch (err) { setError(getSupabaseError(err)) }
    finally { setBusy(false) }
  }

  // Keep the private guest ID in memory only, never in the URL or browser storage.
  if (action === 'lookup' && resolved) {
    return <GuestSelfService lodgeIdOverride={resolved.lodgeId} initialCode={resolved.code} initialReference={resolved.reference} initialAccessCode={resolved.accessCode} onReturnHome={() => { setResolved(null); setGuestId(''); setAccessCode(''); navigate('/') }} />
  }

  return <main className="guest-flow guest-home">
    <header className="guest-brand">
      <Link className="guest-brand-link" to="/" aria-label={tr("LodgeLedger home")}><Brand /></Link><LanguageSwitch />
    </header>
    <section className="guest-card-shell">
      <div className="guest-intro">
        {action !== 'home' && <Link className="guest-back guest-link" to="/"><ArrowLeft size={17}/>{" " + tr("Back to home")}</Link>}
        <h1>{action === 'home' ? tr("Welcome to LodgeLedger") : action === 'checkin' ? tr("Scan lodge QR") : tr("Find your stay")}</h1>
        
      </div>
      {action === 'home' && <>
        <div className="guest-actions">
          <Link className="guest-action primary-action guest-link" to="/guest/check-in"><span className="guest-action-icon"><QrCode size={24} aria-hidden="true"/></span><span><strong>{tr("Check In")}</strong><small>{tr("Scan lodge QR code")}</small></span><ArrowRight size={20} aria-hidden="true"/></Link>
          <Link className="guest-action guest-link" to="/guest/find-stay"><span className="guest-action-icon"><LogOut size={23} aria-hidden="true"/></span><span><strong>{tr("Check Out / Payment")}</strong><small>{tr("Use your guest ID, download receipts")}</small></span><ArrowRight size={19} aria-hidden="true"/></Link>
        </div>
        <div className="guest-home-staff"><Link className="guest-action guest-link" to="/login"><span className="guest-action-icon"><Building2 size={23} aria-hidden="true"/></span><span><strong>{tr("Login")}</strong><small>{tr("Owner and reception only")}</small></span><ArrowRight size={19} aria-hidden="true"/></Link></div>
      </>}
      {action === 'checkin' && (supabase ? <GuestQRScanner/> : <p className="form-error" role="alert">{tr("Guest services are unavailable. Please visit reception.")}</p>)}
      {action === 'lookup' && <form className="guest-form" onSubmit={event => void findStay(event)}>
        <TextField name="guestId" label={tr("Guest ID")} value={guestId} onChange={event => setGuestId(event.target.value)} required placeholder="M20261227-R001" autoComplete="off" spellCheck={false}/>
        {!isGuestCode(guestId.trim().replace(/^GUEST[- ]/i,''))&&<TextField name="accessCode" label={tr("Private access code")} value={accessCode} onChange={event=>setAccessCode(event.target.value)} required placeholder="XXXX-XXXX-XXXX-XXXX" autoComplete="off" spellCheck={false}/>}
        {error && <p className="form-error" role="alert">{uiError(error)}</p>}
        {!supabase && <p className="form-error">{tr("Guest services are unavailable. Please visit reception.")}</p>}
        <SubmitButton busy={busy} disabled={!supabase} idle={tr("Find my stay")} pending={tr("Finding your stay…")}/>
      </form>}
    </section>
    <SiteFooter guest />
  </main>
}
