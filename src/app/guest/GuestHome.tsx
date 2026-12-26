import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Building2, LogIn, LogOut, QrCode, Search, ShieldCheck } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { getSupabaseError, supabase } from '../../lib/supabase'
import { TextField, SubmitButton } from '../../components/FormField'
import { GuestSelfService } from './GuestSelfService'
import { isGuestCode } from '../../lib/guestCode'

export function GuestHome({ action = 'home' }: { action?: 'home' | 'checkin' | 'lookup' }) {
  const navigate = useNavigate()
  const [term, setTerm] = useState('')
  const [search, setSearch] = useState('')
  const [guestId, setGuestId] = useState('')
  const [resolved, setResolved] = useState<{ lodgeId: string; code: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const lodges = useQuery({
    queryKey: ['guest-lodge-search', search],
    enabled: action === 'checkin' && search.length >= 2 && Boolean(supabase),
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase!.rpc('guest_find_lodges', { p_search: search })
      if (error) throw error
      return data
    },
  })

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
      <Link className="brand guest-brand-link" to="/"><span className="brand-mark">LL</span><div><b>LodgeLedger</b><em>TZ</em></div></Link>
      <ShieldCheck size={21} aria-label="Lodge guest service" />
    </header>
    <section className="guest-card-shell">
      <div className="guest-intro">
        {action !== 'home' && <Link className="guest-back guest-link" to="/"><ArrowLeft size={17}/> Back to home</Link>}
        <h1>{action === 'home' ? 'Welcome to LodgeLedger' : action === 'checkin' ? 'Find your lodge' : 'Find your stay'}</h1>
        
      </div>
      {action === 'home' && <>
        <div className="guest-actions">
          <Link className="guest-action primary-action guest-link" to="/guest/check-in"><LogIn size={24}/><span><strong>Check In</strong><small>Enter your details and select a room</small></span><ArrowRight size={20}/></Link>
          <Link className="guest-action guest-link" to="/guest/find-stay"><LogOut size={23}/><span><strong>Check Out / Payment</strong><small>Use your guest ID, download receipts</small></span><ArrowRight size={19}/></Link>
        </div>
        <div className="guest-home-staff"><Link className="guest-action guest-link" to="/login"><Building2 size={23}/><span><strong>Login</strong><small>Owner and reception only</small></span><ArrowRight size={19}/></Link></div>
      </>}
      {action === 'checkin' && <>
        {!supabase && <p className="form-error" role="alert">Guest services are unavailable. Please visit reception.</p>}
        <form className="guest-form" onSubmit={event => { event.preventDefault(); setSearch(term.trim()) }}>
          <TextField label="Lodge name or location" name="lodge" value={term} onChange={event => setTerm(event.target.value)} placeholder="Search by lodge, district or region" minLength={2} maxLength={100} required autoComplete="off" />
          <button className="primary wide" disabled={!supabase || term.trim().length < 2 || lodges.isFetching}><Search size={18}/>{lodges.isFetching ? 'Searching…' : 'Search lodges'}</button>
        </form>
        {lodges.error && <p className="form-error" role="alert">{getSupabaseError(lodges.error)}</p>}
        {search && lodges.isSuccess && (lodges.data.length ? <div className="guest-actions" aria-label="Matching lodges">
          {lodges.data.map(lodge => <Link className="guest-action guest-link" key={lodge.id} to={'/guest/' + lodge.id + '?checkin=1'}><Building2 size={21}/><span><strong>{lodge.name}</strong><small>{[lodge.district,lodge.region].filter(Boolean).join(', ')}</small></span><ArrowRight size={17}/></Link>)}
        </div> : <p className="guest-notice" role="status">No matching lodges are accepting self-service check-ins. Check the name or ask reception.</p>)}
        <div className="guest-qr-tip"><QrCode size={24}/><p>Have a lodge QR code? Scan it with your phone camera to open check-in directly.</p></div>
      </>}
      {action === 'lookup' && <form className="guest-form" onSubmit={event => void findStay(event)}>
        <TextField name="guestId" label="Guest ID" value={guestId} onChange={event => setGuestId(event.target.value)} required placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" autoComplete="off" spellCheck={false}/>
        {error && <p className="form-error" role="alert">{error}</p>}
        {!supabase && <p className="form-error">Guest services are unavailable. Please visit reception.</p>}
        <SubmitButton busy={busy} disabled={!supabase} idle="Find my stay" pending="Finding your stay…"/>
      </form>}
    </section>
    <footer className="guest-footer">Need help? Please speak to lodge reception.</footer>
  </main>
}
