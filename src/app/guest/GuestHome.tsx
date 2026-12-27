import { Brand, SiteFooter } from '../../components/Brand'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Building2, LogOut, QrCode } from 'lucide-react'
import { getSupabaseError, supabase } from '../../lib/supabase'
import { TextField, SubmitButton } from '../../components/FormField'
import { GuestSelfService } from './GuestSelfService'
import { GuestQRScanner } from './GuestQRScanner'
import { isGuestCode } from '../../lib/guestCode'

export function GuestHome({ action = 'home' }: { action?: 'home' | 'checkin' | 'lookup' }) {
  const navigate = useNavigate()
  const [guestId, setGuestId] = useState('')
  const [resolved, setResolved] = useState<{ lodgeId: string; code: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const findStay = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase || busy) return
    setError('')
    const code = guestId.trim().replace(/^GUEST[- ]/i, '').toLowerCase()
    if (!isGuestCode(code)) { setError('Enter the full guest ID.'); return }
    setBusy(true)
    try {
      const { data, error } = await supabase.rpc('guest_find_stay_lodge', { p_code: code })
      if (error) throw error
      if (!data) throw new Error('Guest ID not found or expired. Contact reception.')
      setResolved({ lodgeId: data, code })
    } catch (err) { setError(getSupabaseError(err)) }
    finally { setBusy(false) }
  }

  // Keep the private guest ID in memory only, never in the URL or browser storage.
  if (action === 'lookup' && resolved) {
    return <GuestSelfService lodgeIdOverride={resolved.lodgeId} initialCode={resolved.code} onReturnHome={() => { setResolved(null); setGuestId(''); navigate('/') }} />
  }

  return <main className="guest-flow guest-home">
    <header className="guest-brand">
      <Link className="guest-brand-link" to="/" aria-label="LodgeLedger home"><Brand /></Link>
    </header>
    <section className="guest-card-shell">
      <div className="guest-intro">
        {action !== 'home' && <Link className="guest-back guest-link" to="/"><ArrowLeft size={17}/> Back to home</Link>}
        <h1>{action === 'home' ? 'Welcome to LodgeLedger' : action === 'checkin' ? 'Scan lodge QR' : 'Find your stay'}</h1>
        
      </div>
      {action === 'home' && <>
        <div className="guest-actions">
          <Link className="guest-action primary-action guest-link" to="/guest/check-in"><span className="guest-action-icon"><QrCode size={24} aria-hidden="true"/></span><span><strong>Check In</strong><small>Scan lodge QR code</small></span><ArrowRight size={20} aria-hidden="true"/></Link>
          <Link className="guest-action guest-link" to="/guest/find-stay"><span className="guest-action-icon"><LogOut size={23} aria-hidden="true"/></span><span><strong>Check Out / Payment</strong><small>Use your guest ID, download receipts</small></span><ArrowRight size={19} aria-hidden="true"/></Link>
        </div>
        <div className="guest-home-staff"><Link className="guest-action guest-link" to="/login"><span className="guest-action-icon"><Building2 size={23} aria-hidden="true"/></span><span><strong>Login</strong><small>Owner and reception only</small></span><ArrowRight size={19} aria-hidden="true"/></Link></div>
      </>}
      {action === 'checkin' && (supabase ? <GuestQRScanner/> : <p className="form-error" role="alert">Guest services are unavailable. Please visit reception.</p>)}
      {action === 'lookup' && <form className="guest-form" onSubmit={event => void findStay(event)}>
        <TextField name="guestId" label="Guest ID" value={guestId} onChange={event => setGuestId(event.target.value)} required placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" autoComplete="off" spellCheck={false}/>
        {error && <p className="form-error" role="alert">{error}</p>}
        {!supabase && <p className="form-error">Guest services are unavailable. Please visit reception.</p>}
        <SubmitButton busy={busy} disabled={!supabase} idle="Find my stay" pending="Finding your stay…"/>
      </form>}
    </section>
    <SiteFooter guest />
  </main>
}
