import { tr, useUiLanguage, uiError } from "../lib/i18n"
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { BarChart3, BedDouble, Building2, ClipboardCheck, DollarSign, LayoutDashboard, LogOut, Menu, Moon, ReceiptText, ShieldAlert, Sun, Users, WalletCards, X } from 'lucide-react'
import { useLodgeLiveSync } from '../lib/liveSync'
import { useAppStore } from '../stores/appStore'
import type { Role } from '../types'
import { fetchAuthProfile, getSupabaseError, isSupabaseConfigured, supabase } from '../lib/supabase'
import { ShellSkeleton } from '../components/Skeleton'
import { AuthLayout } from '../components/AuthLayout'
import { Brand, SiteFooter, LanguageSwitch } from '../components/Brand'
import { PasswordField, SubmitButton, TextField } from '../components/FormField'

const GuestHome = lazy(() => import('./guest/GuestHome').then((module) => ({ default: module.GuestHome })))
const GuestSelfService = lazy(() => import('./guest/GuestSelfService').then((module) => ({ default: module.GuestSelfService })))
const GuestInbox = lazy(() => import('./guest/GuestOperations').then((module) => ({ default: module.GuestInbox })))
const GuestInboxAlert = lazy(() => import('./guest/GuestOperations').then((module) => ({ default: module.GuestInboxAlert })))
const GuestQRPanel = lazy(() => import('./guest/GuestOperations').then((module) => ({ default: module.GuestQRPanel })))
const OwnerSignupPage = lazy(() => import('./OwnerRegistration').then((module) => ({ default: module.OwnerSignupPage })))
const OwnerWorkspace = lazy(() => import('./owner/OwnerWorkspace').then((module) => ({ default: module.OwnerWorkspace })))
const OwnerOnboardingPage = lazy(() => import('./OwnerRegistration').then((module) => ({ default: module.OwnerOnboardingPage })))
const OwnerLodgesPage = lazy(() => import('./OwnerRegistration').then((module) => ({ default: module.OwnerLodgesPage })))
const OwnerStaffPage = lazy(() => import('./OwnerRegistration').then((module) => ({ default: module.OwnerStaffPage })))
const SetPasswordPage = lazy(() => import('./OwnerRegistration').then((module) => ({ default: module.SetPasswordPage })))
const ReceptionDashboard = lazy(() => import('./reception/ReceptionWorkspace').then((module) => ({ default: module.ReceptionDashboard })))
const ReceptionRoomsPage = lazy(() => import('./reception/ReceptionWorkspace').then((module) => ({ default: module.ReceptionRoomsPage })))
const GuestRegisterPage = lazy(() => import('./reception/ReceptionWorkspace').then((module) => ({ default: module.GuestRegisterPage })))
const PaymentCollectionPage = lazy(() => import('./reception/ReceptionWorkspace').then((module) => ({ default: module.PaymentCollectionPage })))
const ReceiptsPage = lazy(() => import('./reception/ReceptionWorkspace').then((module) => ({ default: module.ReceiptsPage })))

const ReservationsPage = lazy(() => import('./reception/ReservationsAndShift').then((module) => ({ default: module.ReservationsPage })))
const ShiftPage = lazy(() => import('./reception/ReservationsAndShift').then((module) => ({ default: module.ShiftPage })))

const roleLinks: Record<Role, { label: string; to: string; icon: typeof LayoutDashboard }[]> = {
  RECEPTIONIST: [
    ['Dashboard', '/reception/dashboard', LayoutDashboard], ['Guest requests', '/reception/guest-requests', ClipboardCheck], ['Guest QR', '/reception/guest-qr', ReceiptText], ['Rooms', '/reception/rooms', BedDouble],
    ['Guests', '/reception/ledger', Users], ['Reservations', '/reception/reservations', ClipboardCheck],
    ['Payments', '/reception/payments', WalletCards], ['Receipts', '/reception/receipts', ReceiptText], ['Shift', '/reception/shift', DollarSign]
  ].map(([label, to, icon]) => ({ label: String(label), to: String(to), icon: icon as typeof LayoutDashboard })),
  LODGE_OWNER: [
    ['Dashboard', '/owner/dashboard', LayoutDashboard], ['Lodges', '/owner/lodges', Building2], ['Guest requests','/owner/guest-requests',ClipboardCheck], ['Rooms', '/owner/rooms', BedDouble],
    ['Guest ledger', '/owner/guest-ledger', Users], ['Revenue & reports', '/owner/revenue', BarChart3],
    ['Receptionists', '/owner/staff', Users], ['Guest QR', '/owner/guest-qr', ReceiptText], ['Settings', '/owner/settings', Building2]
  ].map(([label, to, icon]) => ({ label: String(label), to: String(to), icon: icon as typeof LayoutDashboard }))
}

const roleHome: Record<Role, string> = { RECEPTIONIST: '/reception/dashboard', LODGE_OWNER: '/owner/dashboard' }

function LoginPage() {
  useUiLanguage()
  const setAuthenticatedProfile = useAppStore((s) => s.setAuthenticatedProfile)
  const authError = useAppStore((s) => s.authError)
  const setAuthError = useAppStore((s) => s.setAuthError)
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [identifier, setIdentifier] = useState('')
  const [fieldErrors, setFieldErrors] = useState<{ identifier?: string; password?: string }>({})

  const signIn = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError(null)
    setAuthError(null)
    if (!supabase) {
      setError('Supabase authentication is not configured. Check the connection settings.')
      return
    }
    const form = new FormData(event.currentTarget)
    const rawIdentifier = String(form.get('identifier') ?? '').trim()
    const shortLogin = /^[A-Z][0-9]{4}-(R[0-9]{3,19}|OWN-[0-9]{3,19})$/i.test(rawIdentifier) ? rawIdentifier.toUpperCase() : null
    const compactPhone = rawIdentifier.replace(/[\s()-]/g, '')
    const loginId = shortLogin ?? (rawIdentifier.includes('@') ? rawIdentifier
      : /^0[67]\d{8}$/.test(compactPhone) ? '+255' + compactPhone.slice(1)
      : /^255[67]\d{8}$/.test(compactPhone) ? '+' + compactPhone
      : compactPhone)
    const password = String(form.get('password') ?? '')
    const nextErrors = {
      identifier: loginId ? undefined : 'Enter your email, login ID or phone number.',
      password: password ? undefined : 'Enter your password.'
    }
    setFieldErrors(nextErrors)
    if (nextErrors.identifier || nextErrors.password) return
    setBusy(true)
    try {
      const signInWithShortId = async () => {
        const { data: session, error: requestError } = await supabase!.functions.invoke<{access_token: string; refresh_token: string}>('receptionist-login', {
          body: { loginId, password }
        })
        if (requestError) {
          const response = (requestError as { context?: Response }).context
          const details = await response?.json().catch(() => null)
          throw new Error(typeof details?.error === 'string' ? details.error : 'Sign-in temporarily unavailable.')
        }
        if (!session?.access_token || !session.refresh_token) throw new Error('Authentication did not return a session.')
        return supabase!.auth.setSession(session)
      }
      const { data, error: loginError } = shortLogin ? await signInWithShortId()
        : await supabase.auth.signInWithPassword(loginId.includes('@') ? { email: loginId, password } : { phone: loginId, password })
      if (loginError) throw loginError
      if (!data.user) throw new Error('Authentication did not return a user.')
      try {
        const profile = await fetchAuthProfile(data.user.id)
        setAuthenticatedProfile(profile)
        navigate(profile.role === 'LODGE_OWNER' && (profile.accountStatus !== 'ACTIVE' || !profile.lodgeId)
          ? '/owner/onboarding'
          : roleHome[profile.role])
      } catch (profileError) {
        await supabase.auth.signOut()
        throw profileError
      }
    } catch (loginError) {
      setError(getSupabaseError(loginError))
    } finally {
      setBusy(false)
    }
  }

  const sendPasswordReset = async () => {
    setError(null)
    if (!supabase) {
      setError('Password recovery requires configured Supabase Auth.')
      return
    }
    if (/^[A-Z][0-9]{4}-OWN-[0-9]{3,19}$/i.test(identifier.trim())) {
      setError('Enter your registered owner email to reset your password.')
      return
    }
    if (/^[A-Z][0-9]{4}-R[0-9]{3,19}$/i.test(identifier.trim()) || identifier.trim().toLowerCase().endsWith('@lodgeledger.invalid')) {
      setError('Contact your lodge owner to reset your receptionist password.')
      return
    }
    if (!identifier.trim().includes('@')) {
      setFieldErrors((prev) => ({ ...prev, identifier: 'Enter the account email address to reset your password.' }))
      return
    }
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(identifier.trim(), {
        redirectTo: `${window.location.origin}/set-password`
      })
      if (resetError) setError(resetError.message)
      else setAuthError('If the account is registered, Supabase will send password recovery instructions.')
    } catch (resetError) {
      setError(getSupabaseError(resetError))
    }
  }

  return (
    <AuthLayout
      title={tr("Sign in")}
      description={tr("Owner and reception access")}
      footer={<><Link to="/">{tr("Back to guest home")}</Link><p>{tr("New lodge owner?") + " "}<Link to="/register">{tr("Create your account")}</Link></p></>}
    >
      {!isSupabaseConfigured && <p className="form-error" role="alert">{tr("Authentication is not configured. Check the connection settings.")}</p>}
      <form className="auth-form" onSubmit={signIn} noValidate>
        <TextField
          name="identifier"
          label={tr("Email, login ID or phone")}
          type="text"
          autoComplete="username"
          placeholder={tr("Email or staff / owner ID")}
          value={identifier}
          onChange={(event) => { setIdentifier(event.target.value); if (fieldErrors.identifier) setFieldErrors((prev) => ({ ...prev, identifier: undefined })) }}
          onBlur={(event) => setFieldErrors((prev) => ({ ...prev, identifier: event.target.value.trim() ? undefined : 'Enter your email, login ID or phone number.' }))}
          error={tr(fieldErrors.identifier)}
        />
        <PasswordField
          name="password"
          label={tr("Password")}
          autoComplete="current-password"
          placeholder={tr("Enter password")}
          onBlur={(event) => setFieldErrors((prev) => ({ ...prev, password: event.target.value ? undefined : 'Enter your password.' }))}
          error={tr(fieldErrors.password)}
        />
        <div className="login-options">
          <button type="button" className="link-button" onClick={() => void sendPasswordReset()}>{tr("Forgot password?")}</button>
        </div>
        <SubmitButton busy={busy} disabled={!isSupabaseConfigured} idle={tr("Sign in")} pending={tr("Signing in…")} />
      </form>
      {(error || authError) && <p className="form-error" role="alert">{uiError(error || authError)}</p>}
    </AuthLayout>
  )
}

function ProtectedLayout({ allowed }: { allowed: Role[] }) {
  useUiLanguage()
  const role = useAppStore((s) => s.role)
  const accountStatus = useAppStore((s) => s.accountStatus)
  const lodgeId = useAppStore((s) => s.lodgeId)
  const authReady = useAppStore((s) => s.authReady)
  const authError = useAppStore((s) => s.authError)
  const setAuthError = useAppStore((s) => s.setAuthError)
  const logout = useAppStore((s) => s.logout)
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const location = useLocation()
  const [menuOpen, setMenuOpen] = useState(false)
  const [dark, setDark] = useState(localStorage.getItem('ll-theme') === 'dark')
  const live = useLodgeLiveSync(lodgeId,Boolean(authReady && role && accountStatus==='ACTIVE'),role==='LODGE_OWNER')
  const setProfile = useAppStore(state => state.setAuthenticatedProfile)
  const [switching, setSwitching] = useState(false)
  const identity = useQuery({
    queryKey: ['portal-login-id', role], enabled: Boolean(supabase && role && accountStatus === 'ACTIVE'),
    queryFn: async () => { const { data, error } = await supabase!.rpc('my_portal_login_id', {}); if (error) throw error; return data }
  })
  const lodgeOptions = useQuery({
    queryKey: ['portal-lodges', role, lodgeId], enabled: Boolean(supabase && role && lodgeId),
    queryFn: async () => { const {data,error}=await supabase!.from('lodges').select('id,name').eq('status','ACTIVE').order('name'); if(error)throw error; return data }
  })
  const switchLodge = async (id: string) => {
    if (!supabase || role !== 'LODGE_OWNER' || switching || !id || id === lodgeId) return
    setSwitching(true); setAuthError(null)
    try {
      const {error}=await supabase.rpc('owner_select_lodge',{p_lodge:id}); if(error)throw error
      const {data}=await supabase.auth.getUser(); if(!data.user)throw new Error('Sign in again.')
      setProfile(await fetchAuthProfile(data.user.id))
      queryClient.invalidateQueries()
      setMenuOpen(false)
    }catch(e){setAuthError(getSupabaseError(e))}finally{setSwitching(false)}
  }

  useEffect(() => {
    document.documentElement.className = dark ? 'dark' : ''
  }, [dark])
  if (isSupabaseConfigured && !authReady) return <ShellSkeleton />
  if (!role) return <Navigate to="/login" replace />
  if (!allowed.includes(role)) return <Navigate to="/unauthorized" replace />
  if (role === 'LODGE_OWNER' && (accountStatus !== 'ACTIVE' || !lodgeId) && location.pathname !== '/owner/onboarding') {
    return <Navigate to="/owner/onboarding" replace />
  }
  if (role === 'LODGE_OWNER' && accountStatus === 'ACTIVE' && lodgeId && location.pathname === '/owner/onboarding') {
    return <Navigate to="/owner/dashboard" replace />
  }
  const links = roleLinks[role]
  const title = links.find((link) => location.pathname === link.to)?.label ?? 'Workspace'
  const doLogout = async () => {
    if (supabase) {
      const { error } = await supabase.auth.signOut()
      if (error) {
        setAuthError(`Sign out failed: ${error.message}`)
        return
      }
    }
    queryClient.clear()
    logout()
    navigate('/')
  }

  if (role === 'LODGE_OWNER' && location.pathname === '/owner/onboarding') return <OwnerOnboardingPage />
  if (!links.some(link => link.to === location.pathname)) return <Navigate to={roleHome[role]} replace />

  return (
    <div className="app-shell">
      {menuOpen && <button className="backdrop" aria-label={tr("Close navigation")} onClick={() => setMenuOpen(false)} />}
      <aside className={menuOpen ? 'sidebar open' : 'sidebar'}>
        <div className="sidebar-brand"><Brand /><button className="icon-button close-menu" aria-label={tr("Close navigation menu")} onClick={() => setMenuOpen(false)}><X size={18} /></button></div>
        <nav aria-label={tr("Workspace navigation")}>{links.map(({ label, to, icon: Icon }) => <button key={to} className={location.pathname === to ? 'nav-link active' : 'nav-link'} aria-current={location.pathname === to ? 'page' : undefined} onClick={() => { navigate(to); setMenuOpen(false) }}><Icon size={19} aria-hidden="true" /><span>{tr(label)}</span></button>)}</nav>
      </aside>
      <main className="workspace">
        <header className="topbar">
          <button className="icon-button menu-button" aria-label={tr("Open navigation")} aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}><Menu size={20} /></button>
          <div><p className="eyebrow">{role === 'LODGE_OWNER' ? tr("Owner") : tr("Reception")}</p><h1>{tr(title)}</h1></div>
          <div className="top-actions">
            <LanguageSwitch />
            <button className="icon-button" title={tr("Toggle theme")} onClick={() => { setDark((value) => { localStorage.setItem('ll-theme', value ? 'light' : 'dark'); return !value }) }}>{dark ? <Sun size={18} /> : <Moon size={18} />}</button>
            <button className="logout-button" aria-label={tr("Log out")} onClick={() => void doLogout()}><LogOut size={17} /><span>{tr("Log out")}</span></button>
          </div>
        </header>
        <div className="workspace-content">
        <div className="workspace-identity">
          {role === 'LODGE_OWNER' && (lodgeOptions.data?.length ?? 0)>1 ? <label className="workspace-lodge-select">{tr("Lodge")}<select aria-label={tr("Active lodge")} value={lodgeId} disabled={switching} onChange={e=>void switchLodge(e.target.value)}>{(lodgeOptions.data??[]).map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
            : <strong>{lodgeOptions.data?.find(l=>l.id===lodgeId)?.name ?? ''}</strong>}
          {typeof identity.data==='string' && identity.data && <button type="button" className="secondary workspace-login-id" title={tr("Copy login ID")} onClick={()=>void navigator.clipboard.writeText(identity.data!).catch(()=>setAuthError('Could not copy login ID.'))}>{identity.data}</button>}
        </div>
        {!live.online && <p className="form-error" role="status">{tr('Offline. Reconnect to update.')}</p>}
        {location.pathname !== '/reception/guest-requests' && location.pathname !== '/owner/guest-requests' && <Suspense fallback={null}><GuestInboxAlert lodgeId={lodgeId} owner={role==='LODGE_OWNER'} /></Suspense>}
        {authError && <p className="form-error" role="alert">{uiError(authError)}</p>}
        <Routes>
          <Route path="*" element={<PortalPage key={lodgeId} />} />
        </Routes>
        </div>
        <SiteFooter />
      </main>
    </div>
  )
}

function AuthSync() {
  const setAuthenticatedProfile = useAppStore((s) => s.setAuthenticatedProfile)
  const setAuthReady = useAppStore((s) => s.setAuthReady)
  const setAuthError = useAppStore((s) => s.setAuthError)
  const logout = useAppStore((s) => s.logout)
  const queryClient = useQueryClient()
  const activeProfile = useRef<{ userId: string; role: Role; lodgeId: string | null } | null>(null)

  useEffect(() => {
    let active = true
    const client = supabase
    if (!client) {
      logout()
      setAuthReady(true)
      return
    }

    const synchronize = async (session: import('@supabase/supabase-js').Session | null) => {
      if (!active) return
      if (!session) {
        activeProfile.current = null
        queryClient.clear()
        logout()
        setAuthReady(true)
        return
      }
      try {
        const profile = await fetchAuthProfile(session.user.id)
        if (active) {
          const previous = activeProfile.current
          if (!previous || previous.userId !== session.user.id || previous.role !== profile.role || previous.lodgeId !== profile.lodgeId) {
            // Public location options contain no account data. Preserve an in-flight
            // onboarding request while still removing all private queries and mutations.
            queryClient.removeQueries({ predicate: query => query.queryKey[0] !== 'owner-setup-location' })
            queryClient.getMutationCache().clear()
          }
          activeProfile.current = { userId: session.user.id, ...profile }
          setAuthenticatedProfile(profile)
        }
      } catch (error) {
        if (active) {
          setAuthError(getSupabaseError(error))
          activeProfile.current = null
          queryClient.clear()
          logout()
        }
        const { error: signOutError } = await client.auth.signOut()
        if (signOutError && active) setAuthError(`${uiError(getSupabaseError(error))} Sign out failed: ${signOutError.message}`)
      } finally {
        if (active) setAuthReady(true)
      }
    }

    const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
      window.setTimeout(() => { void synchronize(session) }, 0)
    })
    void client.auth.getSession().then(({ data, error }) => {
      if (!active) return
      if (error) {
        setAuthError(`Could not restore the Supabase session: ${error.message}`)
        logout()
        setAuthReady(true)
        return
      }
      void synchronize(data.session)
    }).catch((error: unknown) => {
      if (!active) return
      setAuthError(`Could not restore the Supabase session: ${uiError(getSupabaseError(error))}`)
      logout()
      setAuthReady(true)
    })

    const refreshAssignment = async () => {
      if (!active || activeProfile.current?.role !== 'RECEPTIONIST') return
      const { data } = await client.auth.getSession()
      if (!data.session || !active) return
      try {
        const profile = await fetchAuthProfile(data.session.user.id)
        if (active && activeProfile.current?.lodgeId !== profile.lodgeId) {
          queryClient.clear()
          activeProfile.current = { userId: data.session.user.id, ...profile }
          setAuthenticatedProfile(profile)
        }
      } catch { /* Existing RLS denies revoked lodge access; auth refresh handles revoked accounts. */ }
    }
    const timer = window.setInterval(()=>void refreshAssignment(),15000)
    window.addEventListener('focus',refreshAssignment)
    return () => {
      active = false
      window.clearInterval(timer)
      window.removeEventListener('focus',refreshAssignment)
      subscription.unsubscribe()
    }
  }, [logout, queryClient, setAuthError, setAuthReady, setAuthenticatedProfile])

  return null
}


function PortalPage() {
  useUiLanguage()
  const role = useAppStore((s) => s.role)
  const lodgeId = useAppStore((s) => s.lodgeId)
  const location = useLocation()
  if (!role || !lodgeId) return <Navigate to="/login" replace />
  if (role === 'LODGE_OWNER') {
    if (location.pathname === '/owner/guest-requests') return <GuestInbox lodgeId={lodgeId} owner />
    if (location.pathname === '/owner/guest-qr') return <GuestQRPanel lodgeId={lodgeId} owner />
    if (location.pathname === '/owner/staff') return <OwnerStaffPage />
    if (location.pathname === '/owner/lodges') return <OwnerLodgesPage />
    return <OwnerWorkspace key={location.pathname + lodgeId} lodgeId={lodgeId} page={location.pathname.split('/').pop() ?? 'dashboard'} />
  }
  switch (location.pathname) {
    case '/reception/guest-qr': return <GuestQRPanel lodgeId={lodgeId} />
    case '/reception/guest-requests': return <GuestInbox lodgeId={lodgeId} />
    case '/reception/dashboard': return <ReceptionDashboard lodgeId={lodgeId} />
    case '/reception/rooms': return <ReceptionRoomsPage lodgeId={lodgeId} />
    case '/reception/ledger': return <GuestRegisterPage lodgeId={lodgeId} />
    case '/reception/payments': return <PaymentCollectionPage lodgeId={lodgeId} />
    case '/reception/receipts': return <ReceiptsPage lodgeId={lodgeId} />
    case '/reception/reservations': return <ReservationsPage lodgeId={lodgeId} />
    case '/reception/shift': return <ShiftPage lodgeId={lodgeId} />
    default: return <Navigate to="/reception/dashboard" replace />
  }
}



function UnauthorizedPage() {
  useUiLanguage()
  return <main className="error-page"><ShieldAlert size={40} /><h1>{tr("Unauthorized access")}</h1><p>{tr("Your role does not have permission to view this workspace.")}</p><a href="/login">{tr("Return to login")}</a><SiteFooter /></main>
}

export default function App() {
  useUiLanguage()
  useEffect(() => {
    document.documentElement.classList.toggle('dark', localStorage.getItem('ll-theme') === 'dark')
  }, [])
  return <>
    <AuthSync />
    <Suspense fallback={<ShellSkeleton />}>
      <Routes>
        <Route path="/" element={<GuestHome key="home" />} />
        <Route path="/guest/check-in" element={<GuestHome key="checkin" action="checkin" />} />
        <Route path="/guest/find-stay" element={<GuestHome key="lookup" action="lookup" />} />
        <Route path="/guest/:lodgeId" element={<GuestSelfService />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<OwnerSignupPage />} />
        <Route path="/set-password" element={<SetPasswordPage />} />
        <Route path="/unauthorized" element={<UnauthorizedPage />} />
        <Route path="/reception/*" element={<ProtectedLayout allowed={['RECEPTIONIST']} />} />
        <Route path="/owner/*" element={<ProtectedLayout allowed={['LODGE_OWNER']} />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </Suspense>
  </>
}
