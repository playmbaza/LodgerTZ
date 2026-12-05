import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { BarChart3, BedDouble, Building2, ClipboardCheck, DollarSign, FileText, Globe2, LayoutDashboard, LogOut, Menu, Moon, ReceiptText, Search, ShieldAlert, Sun, Users, WalletCards, X } from 'lucide-react'
import { useAppStore } from '../stores/appStore'
import type { Role } from '../types'
import type { Database } from '../types/database'
import { formatTZS } from '../lib/money'
import { demoEnabled, fetchAuthProfile, getSupabaseError, isSupabaseConfigured, supabase } from '../lib/supabase'
import { AdminMfaGate, SystemAdminPortal } from './SystemAdminPortal'
import { OwnerOnboardingPage, OwnerRegistrationRequestPage, OwnerStaffPage, SetPasswordPage } from './OwnerRegistration'

const roleLinks: Record<Role, { label: string; to: string; icon: typeof LayoutDashboard }[]> = {
  SYSTEM_ADMIN: [
    ['Dashboard', '/admin/dashboard', LayoutDashboard], ['Users', '/admin/users', Users],
    ['Approvals', '/admin/approvals', ClipboardCheck], ['Lodges', '/admin/lodges', Building2],
    ['Government', '/admin/government', Globe2], ['TRA', '/admin/tra', FileText],
    ['Permissions', '/admin/permissions', ShieldAlert], ['Locations', '/admin/locations', Search],
    ['App management', '/admin/app-management', Building2], ['Integrations', '/admin/integrations', WalletCards],
    ['Notifications', '/admin/notifications', ReceiptText], ['Audit logs', '/admin/audit-logs', FileText],
    ['System health', '/admin/system-health', BarChart3], ['Settings', '/admin/settings', ClipboardCheck]
  ].map(([label, to, icon]) => ({ label: String(label), to: String(to), icon: icon as typeof LayoutDashboard })),
  RECEPTIONIST: [
    ['Dashboard', '/reception/dashboard', LayoutDashboard], ['Rooms', '/reception/rooms', BedDouble],
    ['Guest ledger', '/reception/ledger', Users], ['Reservations', '/reception/reservations', ClipboardCheck],
    ['Payments', '/reception/payments', WalletCards], ['Receipts', '/reception/receipts', ReceiptText], ['Shift', '/reception/shift', DollarSign]
  ].map(([label, to, icon]) => ({ label: String(label), to: String(to), icon: icon as typeof LayoutDashboard })),
  LODGE_OWNER: [
    ['Dashboard', '/owner/dashboard', LayoutDashboard], ['Rooms', '/owner/rooms', BedDouble],
    ['Guest ledger', '/owner/guest-ledger', Users], ['Revenue', '/owner/revenue', BarChart3],
    ['Staff', '/owner/staff', Users], ['Staff logs', '/owner/staff-logs', FileText],
    ['Compliance', '/owner/compliance', ShieldAlert], ['Reports', '/owner/reports', ReceiptText],
    ['Settings', '/owner/settings', Building2]
  ].map(([label, to, icon]) => ({ label: String(label), to: String(to), icon: icon as typeof LayoutDashboard })),
  COUNCIL_OFFICER: [
    ['Dashboard', '/council/dashboard', LayoutDashboard], ['Lodges', '/council/lodges', Building2],
    ['Register lodge', '/council/register-lodge', ClipboardCheck], ['Levies', '/council/levies', DollarSign],
    ['Collections', '/council/collections', WalletCards], ['Inspections', '/council/inspections', Search],
    ['Reports', '/council/reports', ReceiptText]
  ].map(([label, to, icon]) => ({ label: String(label), to: String(to), icon: icon as typeof LayoutDashboard })),
  TRA_OFFICER: [
    ['Dashboard', '/tra/dashboard', LayoutDashboard], ['Taxpayers', '/tra/taxpayers', Building2],
    ['Analytics', '/tra/analytics', BarChart3], ['Fiscalization', '/tra/fiscalization', ReceiptText],
    ['Risk monitor', '/tra/risk-monitor', ShieldAlert], ['Audits', '/tra/audits', ClipboardCheck],
    ['Reports', '/tra/reports', FileText]
  ].map(([label, to, icon]) => ({ label: String(label), to: String(to), icon: icon as typeof LayoutDashboard }))
}

const roleHome: Record<Role, string> = {
  SYSTEM_ADMIN: '/admin/dashboard',
  RECEPTIONIST: '/reception/dashboard', LODGE_OWNER: '/owner/dashboard',
  COUNCIL_OFFICER: '/council/dashboard', TRA_OFFICER: '/tra/dashboard'
}

type CouncilDashboardReport = {
  lodges: Array<{
    lodge_id: string; lodge_name: string; rooms: number; occupied: number
    booked_turnover: number; cash_collected: number; booked_nights: number
    levy_outstanding: number; inspections_in_window: number
  }>
  generated_at: string
  disclaimer: string
}

type TraDashboardReport = {
  current_period: string
  lodges: Array<{
    lodge_id: string; lodge_name: string; booked_turnover: number; cash_collected: number
    current_period_return: { status: string; declared_turnover: number; submitted_at: string | null } | null
    open_notices: number
  }>
  generated_at: string
  disclaimer: string
}

type MonthlyRevenueReport = {
  lodge_id: string; period: string; rooms: number
  booked_turnover: number; collected_total: number; refunds_total: number
  expenses_total: number; occupied_nights: number; declared_turnover: number | null
}

function LoginPage() {
  const loginDemo = useAppStore((s) => s.loginDemo)
  const setAuthenticatedProfile = useAppStore((s) => s.setAuthenticatedProfile)
  const authError = useAppStore((s) => s.authError)
  const setAuthError = useAppStore((s) => s.setAuthError)
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [identifier, setIdentifier] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const queryClient = useQueryClient()
  const choose = async (role: Role) => {
    if (supabase) {
      const { error: signOutError } = await supabase.auth.signOut()
      if (signOutError) {
        setError(`Could not switch to demonstration mode: ${signOutError.message}`)
        return
      }
    }
    queryClient.clear()
    loginDemo(role)
    navigate(roleHome[role])
  }

  const signIn = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError(null)
    setAuthError(null)
    if (!supabase) {
      setError('Supabase is not configured. Configure the URL and publishable key, or enable demonstration mode.')
      return
    }
    const form = new FormData(event.currentTarget)
    const identifier = String(form.get('identifier') ?? '').trim()
    const password = String(form.get('password') ?? '')
    if (!identifier || !password) {
      setError('Enter your email or phone number and password.')
      return
    }
    setBusy(true)
    try {
      const credentials = identifier.includes('@')
        ? { email: identifier, password }
        : { phone: identifier, password }
      const { data, error: loginError } = await supabase.auth.signInWithPassword(credentials)
      if (loginError) throw loginError
      if (!data.user) throw new Error('Authentication did not return a user.')
      try {
        const profile = await fetchAuthProfile(data.user.id)
        setAuthenticatedProfile(profile)
        navigate(profile.role === 'LODGE_OWNER' && profile.accountStatus !== 'ACTIVE'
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
    if (!identifier.trim().includes('@')) {
      setError('Enter the account email address to request a password reset.')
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
    <main className="login-shell">
      <section className="login-card">
        <div className="brand"><span className="brand-mark">LL</span><div><b>LodgeLedger</b><em>TZ</em></div></div>
        <p className="eyebrow">Hospitality operations and public revenue compliance</p>
        <h1>Welcome back</h1>
        <form onSubmit={signIn}>
          <label>Email or phone number<input name="identifier" value={identifier} onChange={(event) => setIdentifier(event.target.value)} type="text" autoComplete="username" placeholder="+255 700 000 000" /></label>
          <label>Password<div className="password-field"><input name="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" placeholder="Enter password" /><button type="button" onClick={() => setShowPassword((v) => !v)}>{showPassword ? 'Hide' : 'Show'}</button></div></label>
          <div className="login-options"><label className="checkbox"><input type="checkbox" /> Remember me</label><button type="button" className="link-button" onClick={sendPasswordReset}>Forgot password?</button></div>
          <button className="primary wide" type="submit" disabled={busy || !isSupabaseConfigured}>{busy ? 'Signing in…' : 'Sign in'}</button>
        </form>
        {(error || authError) && <p className="form-error" role="alert">{error || authError}</p>}
        <p><a href="/register">Register a lodge-owner account</a></p>
        {demoEnabled && <>
          <div className="divider"><span>Quick demo login</span></div>
          <div className="demo-grid">
            <button type="button" onClick={() => void choose('RECEPTIONIST')}>Receptionist</button>
            <button type="button" onClick={() => void choose('LODGE_OWNER')}>Lodge owner</button>
            <button type="button" onClick={() => void choose('COUNCIL_OFFICER')}>Council officer</button>
            <button type="button" onClick={() => void choose('TRA_OFFICER')}>TRA officer</button>
          </div>
          <p className="demo-note">DEMONSTRATION ONLY · Fictional data · No real government submission</p>
        </>}
        {!isSupabaseConfigured && !demoEnabled && <p className="form-error">Authentication is not configured. Set Supabase environment variables before using this app.</p>}
      </section>
    </main>
  )
}

function ProtectedLayout({ allowed }: { allowed: Role[] }) {
  const role = useAppStore((s) => s.role)
  const accountStatus = useAppStore((s) => s.accountStatus)
  const authReady = useAppStore((s) => s.authReady)
  const authMode = useAppStore((s) => s.authMode)
  const authError = useAppStore((s) => s.authError)
  const setAuthError = useAppStore((s) => s.setAuthError)
  const logout = useAppStore((s) => s.logout)
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const location = useLocation()
  const [menuOpen, setMenuOpen] = useState(false)
  const [dark, setDark] = useState(localStorage.getItem('ll-theme') === 'dark')
  const [adminMfaVerified, setAdminMfaVerified] = useState(false)
  const { i18n, t } = useTranslation()

  useEffect(() => {
    document.documentElement.className = dark ? 'dark' : ''
  }, [dark])
  if (isSupabaseConfigured && !authReady) return <main className="loading-page">Checking your secure session…</main>
  if (!role) return <Navigate to="/login" replace />
  if (!allowed.includes(role)) return <Navigate to="/unauthorized" replace />
  if (role === 'SYSTEM_ADMIN' && authMode !== 'supabase') return <Navigate to="/login" replace />
  if (role === 'LODGE_OWNER' && accountStatus && accountStatus !== 'ACTIVE' &&
    location.pathname !== '/registration-status' && location.pathname !== '/owner/onboarding') {
    return <Navigate to="/owner/onboarding" replace />
  }
  if (role === 'LODGE_OWNER' && accountStatus === 'ACTIVE' && location.pathname === '/owner/onboarding') {
    return <Navigate to="/owner/dashboard" replace />
  }
  if (role === 'SYSTEM_ADMIN' && !adminMfaVerified) {
    return <AdminMfaGate onVerified={() => setAdminMfaVerified(true)} />
  }
  const links = role === 'LODGE_OWNER' && accountStatus && accountStatus !== 'ACTIVE'
    ? [{ label: 'Registration status', to: '/owner/onboarding', icon: ClipboardCheck }]
    : roleLinks[role]
  const localizedLinks = role === 'SYSTEM_ADMIN'
    ? links.map((link) => ({ ...link, label: t(`adminNav.${link.to.split('/').pop()}`) }))
    : links
  const title = localizedLinks.find((link) => location.pathname === link.to)?.label ?? 'Workspace'
  const doLogout = async () => {
    if (authMode === 'supabase' && supabase) {
      const { error } = await supabase.auth.signOut()
      if (error) {
        setAuthError(`Sign out failed: ${error.message}`)
        return
      }
    }
    queryClient.clear()
    logout()
    navigate('/login')
  }

  if (authMode === 'demo' && !demoEnabled) return <Navigate to="/login" replace />
  if (isSupabaseConfigured && authMode !== 'supabase' && !(authMode === 'demo' && demoEnabled)) return <Navigate to="/login" replace />
  if (role === 'LODGE_OWNER' && location.pathname === '/owner/onboarding') return <OwnerOnboardingPage />
  if (role === 'LODGE_OWNER' && location.pathname === '/registration-status') {
    return <Navigate to="/owner/onboarding" replace />
  }

  return (
    <div className="app-shell">
      {menuOpen && <button className="backdrop" aria-label="Close navigation" onClick={() => setMenuOpen(false)} />}
      <aside className={menuOpen ? 'sidebar open' : 'sidebar'}>
        <div className="brand sidebar-brand"><span className="brand-mark">LL</span><div><b>LodgeLedger</b><em>TZ</em></div><button className="icon-button close-menu" onClick={() => setMenuOpen(false)}><X size={18} /></button></div>
        <nav>{localizedLinks.map(({ label, to, icon: Icon }) => <button key={to} className={location.pathname === to ? 'nav-link active' : 'nav-link'} onClick={() => { navigate(to); setMenuOpen(false) }}><Icon size={18} /><span>{label}</span></button>)}</nav>
        <div className="sidebar-foot"><span className="status-dot" /> {authMode === 'supabase' ? 'Authenticated workspace' : 'Demo workspace active'}</div>
      </aside>
      <main className="workspace">
        <header className="topbar">
          <button className="icon-button menu-button" onClick={() => setMenuOpen(true)}><Menu size={20} /></button>
          <div><p className="eyebrow">{role.replaceAll('_', ' ')}</p><h1>{title}</h1></div>
          <div className="top-actions">
            <button className="icon-button" title="Change language" onClick={() => { const lang = i18n.language === 'sw' ? 'en' : 'sw'; i18n.changeLanguage(lang); localStorage.setItem('ll-language', lang) }}><Globe2 size={18} /></button>
            <button className="icon-button" title="Toggle theme" onClick={() => { setDark((value) => { localStorage.setItem('ll-theme', value ? 'light' : 'dark'); return !value }) }}>{dark ? <Sun size={18} /> : <Moon size={18} />}</button>
            <button className="logout-button" onClick={() => void doLogout()}><LogOut size={17} /><span>Log out</span></button>
          </div>
        </header>
        {authError && <p className="form-error" role="alert">{authError}</p>}
        <Routes>
          <Route path="*" element={<PortalPage />} />
        </Routes>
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
      if (!demoEnabled) logout()
      setAuthReady(true)
      return
    }

    const synchronize = async (session: import('@supabase/supabase-js').Session | null) => {
      if (!active) return
      if (!session) {
        if (useAppStore.getState().authMode !== 'demo') {
          activeProfile.current = null
          queryClient.clear()
          logout()
        }
        setAuthReady(true)
        return
      }
      try {
        const profile = await fetchAuthProfile(session.user.id)
        if (active) {
          const previous = activeProfile.current
          if (!previous || previous.userId !== session.user.id || previous.role !== profile.role || previous.lodgeId !== profile.lodgeId) {
            queryClient.clear()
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
        if (signOutError && active) setAuthError(`${getSupabaseError(error)} Sign out failed: ${signOutError.message}`)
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
      setAuthError(`Could not restore the Supabase session: ${getSupabaseError(error)}`)
      logout()
      setAuthReady(true)
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [logout, queryClient, setAuthError, setAuthReady, setAuthenticatedProfile])

  return null
}

function Kpi({ label, value, accent }: { label: string; value: string; accent?: string }) {
  return <article className="kpi"><p>{label}</p><strong>{value}</strong>{accent && <small>{accent}</small>}</article>
}

function PortalPage() {
  const role = useAppStore((s) => s.role)
  const authMode = useAppStore((s) => s.authMode)
  const lodgeId = useAppStore((s) => s.lodgeId)
  const rooms = useAppStore((s) => s.rooms)
  const stays = useAppStore((s) => s.stays)
  const lodges = useAppStore((s) => s.lodges)
  const [selectedRoom, setSelectedRoom] = useState<number | string | null>(null)
  const [operationError, setOperationError] = useState<string | null>(null)
  const queryClient = useQueryClient()
  const checkIn = useAppStore((s) => s.checkIn)
  const checkOut = useAppStore((s) => s.checkOut)
  const setRoomStatus = useAppStore((s) => s.setRoomStatus)
  const location = useLocation()
  const backendMode = isSupabaseConfigured && authMode === 'supabase'
  const ownerStaffRoute = backendMode && role === 'LODGE_OWNER' && location.pathname === '/owner/staff'
  const dbRoomsQuery = useQuery({
    queryKey: ['supabase-rooms', lodgeId],
    enabled: backendMode && role === 'RECEPTIONIST',
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase.from('rooms').select('id,lodge_id,number,room_type,rate,status').eq('lodge_id', lodgeId).order('number')
      if (error) throw error
      return data
    }
  })
  const dbStaysQuery = useQuery({
    queryKey: ['supabase-stays', lodgeId],
    enabled: backendMode && !ownerStaffRoute && ['RECEPTIONIST', 'LODGE_OWNER'].includes(role ?? ''),
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase.from('stays').select('id,lodge_id,room_id,guest_id,check_in,expected_out,check_out,rate,nights').eq('lodge_id', lodgeId).order('check_in', { ascending: false })
      if (error) throw error
      return data
    }
  })
  const stayGuestIds = (dbStaysQuery.data ?? []).map((stay) => stay.guest_id)
  const dbGuestsQuery = useQuery({
    queryKey: ['supabase-guests', lodgeId, stayGuestIds],
    enabled: backendMode && role === 'RECEPTIONIST' && stayGuestIds.length > 0,
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase.from('guests').select('id,full_name,nationality').in('id', stayGuestIds)
      if (error) throw error
      return data
    }
  })
  const dbLodgesQuery = useQuery({
    queryKey: ['supabase-lodges', role],
    enabled: backendMode && (role === 'COUNCIL_OFFICER' || role === 'TRA_OFFICER'),
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase.from('lodges')
        .select('id,name,region,district,council,ward,tin,vrn,license_no')
        .order('name')
      if (error) throw error
      return data
    }
  })
  const dashboardQuery = useQuery({
    queryKey: ['supabase-dashboard', role, lodgeId],
    enabled: backendMode && !ownerStaffRoute && (role === 'LODGE_OWNER' || role === 'COUNCIL_OFFICER' || role === 'TRA_OFFICER'),
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const now = new Date()
      const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString()
      const { data, error } = await supabase.rpc('dashboard', { p_from: from, p_to: now.toISOString() })
      if (error) throw error
      return data
    }
  })
  const councilDashboardQuery = useQuery({
    queryKey: ['supabase-council-dashboard', role],
    enabled: backendMode && role === 'COUNCIL_OFFICER',
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const now = new Date()
      const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString()
      const { data, error } = await supabase.rpc('get_council_dashboard', { p_from: from, p_to: now.toISOString() })
      if (error) throw error
      return data as CouncilDashboardReport | null
    }
  })
  const traDashboardQuery = useQuery({
    queryKey: ['supabase-tra-dashboard', role],
    enabled: backendMode && role === 'TRA_OFFICER',
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const now = new Date()
      const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString()
      const { data, error } = await supabase.rpc('get_tra_dashboard', { p_from: from, p_to: now.toISOString() })
      if (error) throw error
      return data as TraDashboardReport | null
    }
  })
  const dbPaymentsQuery = useQuery({
    queryKey: ['supabase-payments', lodgeId],
    enabled: backendMode && !ownerStaffRoute && (role === 'RECEPTIONIST' || role === 'LODGE_OWNER'),
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase.from('payments').select('stay_id,amount,method').eq('lodge_id', lodgeId)
      if (error) throw error
      return data
    }
  })
  if (backendMode && role === 'SYSTEM_ADMIN') return <SystemAdminPortal />
  if (ownerStaffRoute) return <OwnerStaffPage />
  const activeStays = stays.filter((stay) => !stay.checkedOutAt)
  const lodgeStays = activeStays.filter((stay) => stay.lodgeId === lodgeId)
  const revenue = lodgeStays.reduce((sum, stay) => sum + stay.nightlyRateMinor * stay.nights, 0)
  const supportedBackendRoutes: Record<Role, string[]> = {
    SYSTEM_ADMIN: [
      '/admin/dashboard', '/admin/users', '/admin/approvals', '/admin/lodges',
      '/admin/government', '/admin/tra', '/admin/permissions', '/admin/locations',
      '/admin/app-management', '/admin/integrations', '/admin/notifications',
      '/admin/audit-logs', '/admin/system-health', '/admin/settings'
    ],
    RECEPTIONIST: ['/reception/dashboard', '/reception/rooms', '/reception/ledger', '/reception/payments', '/reception/reservations', '/reception/shift'],
    LODGE_OWNER: ['/owner/dashboard', '/owner/guest-ledger', '/owner/revenue', '/owner/staff'],
    COUNCIL_OFFICER: ['/council/dashboard', '/council/lodges'],
    TRA_OFFICER: ['/tra/dashboard', '/tra/taxpayers']
  }
  if (backendMode && role && !supportedBackendRoutes[role].includes(location.pathname)) {
    return <article className="panel"><h2>This module is not connected yet</h2><p>The provided backend package does not include this workflow. No local demo records are shown in authenticated Supabase workspaces.</p></article>
  }

  if (location.pathname.endsWith('/rooms') && role === 'RECEPTIONIST') {
    if (backendMode) {
      const remoteRooms = dbRoomsQuery.data ?? []
      const remoteStays = dbStaysQuery.data ?? []
      const loadError = dbRoomsQuery.error ?? dbStaysQuery.error
      const selectedDbRoom = remoteRooms.find((room) => room.id === selectedRoom)
      const setRemoteRoomAction = async (room: typeof remoteRooms[number], stay?: typeof remoteStays[number]) => {
        if (!supabase) return
        setOperationError(null)
        const result = stay
          ? await supabase.rpc('check_out', { p_stay: stay.id })
          : room.status === 'Needs Cleaning'
            ? await supabase.rpc('mark_clean', { p_room: room.id })
            : null
        if (result?.error) {
          setOperationError(result.error.message)
          return
        }
        if (!result && room.status === 'Available') {
          setSelectedRoom(room.id)
          return
        }
        if (!result) {
          setOperationError(`Room action is not available for status ${room.status}.`)
          return
        }
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['supabase-rooms', lodgeId] }),
          queryClient.invalidateQueries({ queryKey: ['supabase-stays', lodgeId] }),
          queryClient.invalidateQueries({ queryKey: ['supabase-dashboard'] })
        ])
      }
      return <><div className="section-heading"><div><p className="eyebrow">Authorized lodge</p><h2>Room board</h2></div></div>
        {loadError && <p className="form-error" role="alert">{getSupabaseError(loadError)}</p>}
        {operationError && <p className="form-error" role="alert">{operationError}</p>}
        {dbRoomsQuery.isPending ? <p>Loading rooms…</p> : <div className="room-grid">{remoteRooms.map((room) => {
          const stay = remoteStays.find((item) => item.room_id === room.id && !item.check_out)
          return <article className="room-card" key={room.id}><div className="room-card-head"><span>{room.number}</span><span className={`status ${room.status.toLowerCase().replaceAll(' ', '-')}`}>{room.status}</span></div><p>{room.room_type}</p><strong>{formatTZS(Number(room.rate) * 100)}</strong><small>per night</small><button disabled={dbStaysQuery.isPending} onClick={() => void setRemoteRoomAction(room, stay)}>{stay ? 'Check out' : room.status === 'Needs Cleaning' ? 'Mark clean' : room.status === 'Available' ? 'Check in' : 'Unavailable'}</button></article>
        })}</div>}
        {selectedDbRoom && <SupabaseCheckInDrawer room={selectedDbRoom} onClose={() => setSelectedRoom(null)} onComplete={async () => {
          setSelectedRoom(null)
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: ['supabase-rooms', lodgeId] }),
            queryClient.invalidateQueries({ queryKey: ['supabase-stays', lodgeId] }),
            queryClient.invalidateQueries({ queryKey: ['supabase-payments', lodgeId] }),
            queryClient.invalidateQueries({ queryKey: ['supabase-dashboard'] })
          ])
        }} />}
      </>
    }
    return <><div className="section-heading"><div><p className="eyebrow">Mlimani View Lodge</p><h2>Room board</h2></div><button className="primary" onClick={() => setSelectedRoom(rooms.find((room) => room.status === 'Available')?.id ?? null)}>New check-in</button></div>
      <div className="room-grid">{rooms.map((room) => {
        const stay = activeStays.find((item) => item.roomId === room.id)
        return <article className="room-card" key={room.id}><div className="room-card-head"><span>{room.number}</span><span className={`status ${room.status.toLowerCase().replaceAll(' ', '-')}`}>{room.status}</span></div><p>{room.type}</p><strong>{formatTZS(room.rateMinor)}</strong><small>per night</small><button onClick={() => { if (stay) checkOut(stay.id); else if (room.status === 'Needs Cleaning') setRoomStatus(room.id, 'Available'); else setSelectedRoom(room.id) }}>{stay ? 'Check out' : room.status === 'Needs Cleaning' ? 'Mark clean' : 'Check in'}</button></article>
      })}</div>
      {typeof selectedRoom === 'number' && <CheckInDrawer roomId={selectedRoom} lodgeId={lodgeId} onClose={() => setSelectedRoom(null)} onSubmit={(stay) => { checkIn(stay); setSelectedRoom(null) }} />}
    </>
  }

  if (location.pathname.includes('/lodges') || location.pathname.includes('/taxpayers')) {
    if (backendMode) {
      return <article className="panel"><div className="panel-head"><h2>{role === 'TRA_OFFICER' ? 'Taxpayer directory' : 'Registered lodges'}</h2></div>
        {dbLodgesQuery.error && <p className="form-error" role="alert">{getSupabaseError(dbLodgesQuery.error)}</p>}
        {dbLodgesQuery.isPending ? <p>Loading authorized lodges…</p> : <div className="table-wrap"><table><thead><tr><th>Business</th><th>TIN</th><th>Jurisdiction</th><th>License</th></tr></thead><tbody>{(dbLodgesQuery.data ?? []).map((item) => <tr key={item.id}><td><b>{item.name}</b></td><td>{item.tin}</td><td>{item.ward}, {item.council}</td><td>{item.license_no}</td></tr>)}</tbody></table></div>}
      </article>
    }
    const targetLodges = role === 'COUNCIL_OFFICER' ? lodges.filter((item) => item.region === 'Dar es Salaam' && item.district === 'Kinondoni') : lodges
    return <article className="panel"><div className="panel-head"><h2>{role === 'TRA_OFFICER' ? 'Taxpayer directory' : 'Registered lodges'}</h2><button className="secondary"><Search size={16} /> Search</button></div><div className="table-wrap"><table><thead><tr><th>Business</th><th>TIN</th><th>Jurisdiction</th><th>Capacity</th><th>Status</th></tr></thead><tbody>{targetLodges.map((item) => <tr key={item.id}><td><b>{item.name}</b><small>{item.licenseNumber}</small></td><td>{item.tin}</td><td>{item.ward}</td><td>{item.capacity}</td><td><span className="status active-status">Active</span></td></tr>)}</tbody></table></div></article>
  }

  if (location.pathname.endsWith('/ledger') || location.pathname.endsWith('/guest-ledger') || location.pathname.endsWith('/receipts') || location.pathname.endsWith('/payments')) {
    if (backendMode) {
      const guestNames = new Map((dbGuestsQuery.data ?? []).map((guest) => [guest.id, guest]))
      const paymentsByStay = new Map<string, { amount: number; methods: Set<string> }>()
      for (const payment of dbPaymentsQuery.data ?? []) {
        const total = paymentsByStay.get(payment.stay_id) ?? { amount: 0, methods: new Set<string>() }
        total.amount += Number(payment.amount)
        total.methods.add(payment.method)
        paymentsByStay.set(payment.stay_id, total)
      }
      const loadError = dbStaysQuery.error ?? dbGuestsQuery.error ?? dbPaymentsQuery.error
      return <article className="panel"><div className="panel-head"><h2>Guest ledger</h2><span className="demo-note">{role === 'LODGE_OWNER' ? 'Guest identities are restricted' : 'Authorized lodge records'}</span></div>
        {loadError && <p className="form-error" role="alert">{getSupabaseError(loadError)}</p>}
        {dbStaysQuery.isPending ? <p>Loading authorized stays…</p> : <div className="table-wrap"><table><thead><tr><th>Guest</th><th>Room ID</th><th>Nights</th><th>Payment method</th><th>Booked value</th><th>Paid</th><th>Outstanding</th><th>Status</th></tr></thead><tbody>{(dbStaysQuery.data ?? []).map((stay) => {
          const guest = guestNames.get(stay.guest_id)
          const payment = paymentsByStay.get(stay.id)
          const bookedValue = Number(stay.rate) * Number(stay.nights)
          const outstanding = bookedValue - (payment?.amount ?? 0)
          return <tr key={stay.id}><td><b>{role === 'RECEPTIONIST' ? guest?.full_name ?? 'Guest record' : 'Guest identity restricted'}</b>{role === 'RECEPTIONIST' && guest?.nationality && <small>{guest.nationality}</small>}</td><td>{stay.room_id.slice(0, 8)}</td><td>{stay.nights}</td><td>{payment?.methods.size ? [...payment.methods].join(', ') : 'Not paid'}</td><td>{formatTZS(bookedValue * 100)}</td><td>{formatTZS((payment?.amount ?? 0) * 100)}</td><td>{formatTZS(outstanding * 100)}</td><td><span className={stay.check_out ? 'status needs-cleaning' : 'status occupied'}>{stay.check_out ? 'Checked out' : 'Active'}</span></td></tr>
        })}</tbody></table></div>}
      </article>
    }
    return <article className="panel"><div className="panel-head"><h2>Guest ledger</h2><input className="search-input" placeholder="Search fictional guest or room" /></div><div className="table-wrap"><table><thead><tr><th>Guest</th><th>Room</th><th>Nights</th><th>Payment method</th><th>Booked value</th><th>Status</th></tr></thead><tbody>{stays.filter((stay) => stay.lodgeId === lodgeId).map((stay) => <tr key={stay.id}><td><b>{stay.guestName}</b><small>{stay.nationality}</small></td><td>{stay.roomId}</td><td>{stay.nights}</td><td>{stay.method}</td><td>{formatTZS(stay.nightlyRateMinor * stay.nights)}</td><td><span className={stay.checkedOutAt ? 'status needs-cleaning' : 'status occupied'}>{stay.checkedOutAt ? 'Checked out' : 'Active'}</span></td></tr>)}</tbody></table></div></article>
  }

  if (backendMode && role === 'LODGE_OWNER' && location.pathname === '/owner/revenue') {
    return <SupabaseOwnerRevenuePage lodgeId={lodgeId} />
  }

  if (backendMode && role === 'RECEPTIONIST' && location.pathname === '/reception/reservations') {
    return <SupabaseReservationsPage lodgeId={lodgeId} rooms={dbRoomsQuery.data ?? []} />
  }
  if (backendMode && role === 'RECEPTIONIST' && location.pathname === '/reception/shift') {
    return <SupabaseShiftPage lodgeId={lodgeId} />
  }

  if (role === 'COUNCIL_OFFICER') {
    if (backendMode) {
      const report = councilDashboardQuery.data
      const rows = report?.lodges ?? []
      const totalRooms = rows.reduce((sum, item) => sum + Number(item.rooms), 0)
      const occupied = rows.reduce((sum, item) => sum + Number(item.occupied), 0)
      const booked = rows.reduce((sum, item) => sum + Number(item.booked_turnover), 0)
      const levyOutstanding = rows.reduce((sum, item) => sum + Number(item.levy_outstanding), 0)
      const loadError = councilDashboardQuery.error
      return <>
        {loadError && <p className="form-error" role="alert">{getSupabaseError(loadError)}</p>}
        {councilDashboardQuery.isPending ? <p>Loading authorized council data…</p> : <>
          <div className="kpi-grid"><Kpi label="Authorized lodges" value={String(rows.length)} /><Kpi label="Rooms" value={String(totalRooms)} /><Kpi label="Occupied rooms" value={String(occupied)} /><Kpi label="Booked turnover" value={formatTZS(booked * 100)} accent="Aggregate · not a verified levy" /><Kpi label="Levy outstanding (internal)" value={formatTZS(levyOutstanding * 100)} accent="Internal estimates only" /></div>
          <article className="panel"><h2>Authorized jurisdiction overview</h2>{rows.length === 0 ? <p>No lodges are assigned to your council jurisdiction yet.</p> : <div className="table-wrap"><table><thead><tr><th>Lodge</th><th>Rooms</th><th>Occupied</th><th>Booked turnover</th><th>Collected</th><th>Levy outstanding</th><th>Inspections</th></tr></thead><tbody>{rows.map((item) => <tr key={item.lodge_id}><td>{item.lodge_name}</td><td>{item.rooms}</td><td>{item.occupied}</td><td>{formatTZS(Number(item.booked_turnover) * 100)}</td><td>{formatTZS(Number(item.cash_collected) * 100)}</td><td>{formatTZS(Number(item.levy_outstanding) * 100)}</td><td>{item.inspections_in_window}</td></tr>)}</tbody></table></div>}<p className="demo-note">{report?.disclaimer}</p></article>
        </>}
      </>
    }
    const councilLodges = lodges.filter((item) => item.region === 'Dar es Salaam' && item.district === 'Kinondoni')
    return <><div className="kpi-grid"><Kpi label="Registered lodges" value={String(councilLodges.length)} /><Kpi label="Active lodges" value={String(councilLodges.length)} /><Kpi label="Guests checked in" value={String(lodgeStays.length)} /><Kpi label="Illustrative levy" value={formatTZS(revenue * 10 / 100)} accent="Unverified demo assumption" /></div><article className="panel"><h2>Jurisdiction overview</h2><p>Region: Dar es Salaam · District: Kinondoni · Council: Kinondoni Municipal</p><div className="table-wrap"><table><thead><tr><th>Lodge</th><th>Ward</th><th>Declared</th><th>Illustrative levy</th><th>Inspection</th></tr></thead><tbody>{councilLodges.map((item) => <tr key={item.id}><td>{item.name}</td><td>{item.ward}</td><td>{formatTZS(0)}</td><td>{formatTZS(revenue * 10 / 100)}</td><td><span className="status reserved">Pending</span></td></tr>)}</tbody></table></div></article></>
  }
  if (role === 'TRA_OFFICER') {
    if (backendMode) {
      const report = traDashboardQuery.data
      const rows = report?.lodges ?? []
      const turnover = rows.reduce((sum, item) => sum + Number(item.booked_turnover), 0)
      const collected = rows.reduce((sum, item) => sum + Number(item.cash_collected), 0)
      const openNotices = rows.reduce((sum, item) => sum + Number(item.open_notices), 0)
      const submittedReturns = rows.filter((item) => item.current_period_return).length
      const loadError = traDashboardQuery.error
      return <>
        {loadError && <p className="form-error" role="alert">{getSupabaseError(loadError)}</p>}
        {traDashboardQuery.isPending ? <p>Loading authorized TRA data…</p> : <>
          <div className="kpi-grid"><Kpi label="Authorized taxpayers" value={String(rows.length)} /><Kpi label="Current-period returns" value={`${submittedReturns} / ${rows.length}`} accent="Internal submissions" /><Kpi label="Booked turnover" value={formatTZS(turnover * 100)} accent="Recorded, not verified" /><Kpi label="Payments collected" value={formatTZS(collected * 100)} /><Kpi label="Open audit notices" value={String(openNotices)} /><Kpi label="Tax assessment" value="Not calculated" accent="No verified statutory configuration" /></div>
          <article className="panel"><h2>Authorized taxpayer directory</h2><p className="warning-text">Turnover metrics are review indicators, not tax findings.</p>{rows.length === 0 ? <p>No lodges are assigned to your TRA jurisdiction yet.</p> : <div className="table-wrap"><table><thead><tr><th>Business</th><th>Booked turnover</th><th>Collected</th><th>Current return</th><th>Open notices</th></tr></thead><tbody>{rows.map((item) => <tr key={item.lodge_id}><td>{item.lodge_name}</td><td>{formatTZS(Number(item.booked_turnover) * 100)}</td><td>{formatTZS(Number(item.cash_collected) * 100)}</td><td>{item.current_period_return ? <span className="status reserved">{item.current_period_return.status}</span> : 'Not submitted'}</td><td>{item.open_notices}</td></tr>)}</tbody></table></div>}<p className="demo-note">{report?.disclaimer}</p></article>
        </>}
      </>
    }
    return <><div className="kpi-grid"><Kpi label="Registered taxpayers" value={String(lodges.length)} /><Kpi label="Logged guest nights" value={String(lodgeStays.reduce((s, stay) => s + stay.nights, 0))} /><Kpi label="Booked turnover" value={formatTZS(revenue)} accent="Recorded, not verified" /><Kpi label="High-risk review queue" value="2" accent="Explainable indicators" /></div><article className="panel"><h2>Revenue variance overview</h2><p className="warning-text">Variance indicators are for human review and are not findings of tax evasion.</p><div className="table-wrap"><table><thead><tr><th>Taxpayer</th><th>Guest nights</th><th>Booked turnover</th><th>Fiscalization</th><th>Review</th></tr></thead><tbody>{lodges.map((item) => <tr key={item.id}><td><b>{item.name}</b><small>{item.tin}</small></td><td>{item.id === lodgeId ? lodgeStays.reduce((s, stay) => s + stay.nights, 0) : 0}</td><td>{item.id === lodgeId ? formatTZS(revenue) : formatTZS(0)}</td><td>{item.efdStatus}</td><td><span className="status reserved">Review</span></td></tr>)}</tbody></table></div></article></>
  }

  const occupied = lodgeStays.length
  const occupancy = rooms.length ? Math.round(occupied / rooms.length * 100) : 0
  if (role === 'RECEPTIONIST' && backendMode) {
    const remoteRooms = dbRoomsQuery.data ?? []
    const remoteStays = dbStaysQuery.data ?? []
    const bookedValue = remoteStays.reduce((sum, stay) => sum + Number(stay.rate) * Number(stay.nights), 0)
    const collected = (dbPaymentsQuery.data ?? []).reduce((sum, payment) => sum + Number(payment.amount), 0)
    const occupiedRooms = remoteRooms.filter((room) => room.status === 'Occupied').length
    const requestError = dbRoomsQuery.error ?? dbStaysQuery.error ?? dbPaymentsQuery.error
    if (requestError) return <p className="form-error" role="alert">{getSupabaseError(requestError)}</p>
    return <><div className="kpi-grid"><Kpi label="Occupied rooms" value={`${occupiedRooms} / ${remoteRooms.length}`} /><Kpi label="Recorded booked value" value={formatTZS(bookedValue * 100)} /><Kpi label="Payments collected" value={formatTZS(collected * 100)} /><Kpi label="Active guest stays" value={String(remoteStays.filter((stay) => !stay.check_out).length)} /></div><article className="panel"><h2>Reception operations</h2><p>Room status, stay records and payment totals are loaded under your assigned lodge access.</p></article></>
  }
  if (role === 'LODGE_OWNER' && backendMode) {
    const row = (dashboardQuery.data ?? []).find((item) => item.lodge_id === lodgeId)
    if (dashboardQuery.error) return <p className="form-error" role="alert">{getSupabaseError(dashboardQuery.error)}</p>
    return <><div className="kpi-grid"><Kpi label="Monthly booked turnover" value={formatTZS(Number(row?.booked_turnover ?? 0) * 100)} /><Kpi label="Cash collected" value={formatTZS(Number(row?.cash_collected ?? 0) * 100)} /><Kpi label="Occupancy" value={`${row?.rooms ? Math.round(Number(row.occupied) / Number(row.rooms) * 100) : 0}%`} /><Kpi label="Active stays" value={String(row?.occupied ?? 0)} /><Kpi label="Guest nights" value={String(row?.booked_nights ?? 0)} /><Kpi label="Tax calculations" value="Not configured" accent="Requires verified statutory rules" /></div><article className="panel"><div className="panel-head"><h2>Monthly operational summary</h2><span className="status active-status">Supabase data</span></div><p>Booked turnover and collected payments are separate measures. Government obligations are not calculated or submitted.</p></article></>
  }
  return <><div className="kpi-grid"><Kpi label="Today's booked revenue" value={formatTZS(revenue)} /><Kpi label="Cash collected" value={formatTZS(lodgeStays.reduce((s, stay) => s + stay.amountPaidMinor, 0))} /><Kpi label="Occupancy" value={`${occupancy}%`} /><Kpi label="ADR" value={formatTZS(occupied ? revenue / occupied : 0)} /><Kpi label="RevPAR" value={formatTZS(rooms.length ? revenue / rooms.length : 0)} /><Kpi label="Illustrative municipal levy" value={formatTZS(revenue * 10 / 100)} accent="Demo assumption only" /></div><article className="panel"><div className="panel-head"><h2>Daily revenue trend</h2><span className="status active-status">Live demo</span></div><div className="chart-bars">{[38, 52, 44, 68, 61, 76, 58].map((value, i) => <div key={i}><span style={{ height: `${value}%` }} /><small>{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][i]}</small></div>)}</div></article></>
}

function SupabaseOwnerRevenuePage({ lodgeId }: { lodgeId: string }) {
  const now = new Date()
  const period = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 10)
  const monthlyQuery = useQuery({
    queryKey: ['supabase-monthly-revenue', lodgeId, period],
    enabled: Boolean(supabase && lodgeId),
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase.rpc('calculate_monthly_revenue', { p_lodge: lodgeId, p_period: period })
      if (error) throw error
      return data as MonthlyRevenueReport
    }
  })
  const ledgerQuery = useQuery({
    queryKey: ['supabase-revenue-ledger', lodgeId],
    enabled: Boolean(supabase && lodgeId),
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase.from('revenue_ledger')
        .select('id,entry_type,amount,recorded_at')
        .eq('lodge_id', lodgeId)
        .order('recorded_at', { ascending: false })
        .limit(50)
      if (error) throw error
      return data
    }
  })
  const loadError = monthlyQuery.error ?? ledgerQuery.error
  if (loadError) {
    return <article className="panel"><h2>Revenue</h2><p className="form-error" role="alert">{getSupabaseError(loadError)}</p></article>
  }
  if (monthlyQuery.isPending || ledgerQuery.isPending) {
    return <article className="panel"><h2>Revenue</h2><p>Loading authorized revenue data…</p></article>
  }
  const report = monthlyQuery.data
  const entries = ledgerQuery.data ?? []
  return <>
    <div className="kpi-grid">
      <Kpi label="Booked turnover (month)" value={formatTZS(Number(report?.booked_turnover ?? 0) * 100)} />
      <Kpi label="Payments collected" value={formatTZS(Number(report?.collected_total ?? 0) * 100)} />
      <Kpi label="Refunds authorized" value={formatTZS(Number(report?.refunds_total ?? 0) * 100)} />
      <Kpi label="Expenses recorded" value={formatTZS(Number(report?.expenses_total ?? 0) * 100)} />
      <Kpi label="Occupied nights" value={String(report?.occupied_nights ?? 0)} />
      <Kpi label="Declared turnover" value={report?.declared_turnover == null ? 'Not submitted' : formatTZS(Number(report.declared_turnover) * 100)} accent="Internal monthly return" />
    </div>
    <article className="panel">
      <div className="panel-head"><h2>Revenue ledger</h2><span className="status active-status">Supabase data</span></div>
      {entries.length === 0 ? <p>No revenue entries have been recorded for this lodge yet.</p> : <div className="table-wrap"><table><thead><tr><th>Entry</th><th>Amount</th><th>Recorded at</th></tr></thead><tbody>{entries.map((entry) => <tr key={entry.id}><td>{entry.entry_type}</td><td>{formatTZS(Number(entry.amount) * 100)}</td><td>{new Date(entry.recorded_at).toLocaleString()}</td></tr>)}</tbody></table></div>}
      <p className="demo-note">Internal management report; not an official financial statement.</p>
    </article>
  </>
}

function SupabaseReservationsPage({ lodgeId, rooms }: { lodgeId: string; rooms: SupabaseRoom[] }) {
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const requestId = useRef(crypto.randomUUID())
  const reservationsQuery = useQuery({
    queryKey: ['supabase-reservations', lodgeId],
    enabled: Boolean(supabase && lodgeId),
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error: requestError } = await supabase.from('reservations')
        .select('id,room_id,check_in,expected_out,rate,status')
        .eq('lodge_id', lodgeId)
        .order('check_in', { ascending: true })
      if (requestError) throw requestError
      return data
    }
  })
  const reservationIds = (reservationsQuery.data ?? []).map((reservation) => reservation.id)
  const contactsQuery = useQuery({
    queryKey: ['supabase-reservation-contacts', lodgeId, reservationIds],
    enabled: Boolean(supabase && reservationIds.length),
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error: requestError } = await supabase.from('reservation_contacts')
        .select('reservation_id,guest_name,phone')
        .eq('lodge_id', lodgeId)
        .in('reservation_id', reservationIds)
      if (requestError) throw requestError
      return data
    }
  })

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    const roomId = String(values.get('room') ?? '')
    const guestName = String(values.get('guestName') ?? '').trim()
    const guestPhone = String(values.get('guestPhone') ?? '').trim()
    const checkIn = new Date(String(values.get('checkIn') ?? ''))
    const expectedOut = new Date(String(values.get('expectedOut') ?? ''))
    if (!roomId || !guestName || !Number.isFinite(checkIn.getTime()) || !Number.isFinite(expectedOut.getTime()) || expectedOut <= checkIn) {
      setError('Choose a room, enter a guest name, and provide a valid stay period.')
      return
    }
    if (!supabase) {
      setError('Supabase is not configured.')
      return
    }

    setBusy(true)
    setError(null)
    try {
      const { error: requestError } = await supabase.rpc('create_reservation', {
        p_room: roomId,
        p_guest_name: guestName,
        p_guest_phone: guestPhone || null,
        p_check_in: checkIn.toISOString(),
        p_expected_out: expectedOut.toISOString(),
        p_request: requestId.current
      })
      if (requestError) throw requestError
      requestId.current = crypto.randomUUID()
      form.reset()
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['supabase-reservations', lodgeId] }),
        queryClient.invalidateQueries({ queryKey: ['supabase-reservation-contacts', lodgeId] })
      ])
    } catch (requestError) {
      setError(getSupabaseError(requestError))
    } finally {
      setBusy(false)
    }
  }

  const cancel = async (reservationId: string) => {
    if (!supabase) {
      setError('Supabase is not configured.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const { error: requestError } = await supabase.rpc('cancel_reservation', { p_reservation: reservationId })
      if (requestError) throw requestError
      await queryClient.invalidateQueries({ queryKey: ['supabase-reservations', lodgeId] })
    } catch (requestError) {
      setError(getSupabaseError(requestError))
    } finally {
      setBusy(false)
    }
  }

  const contacts = new Map((contactsQuery.data ?? []).map((contact) => [contact.reservation_id, contact]))
  const roomNumbers = new Map(rooms.map((room) => [room.id, room.number]))
  const loadError = reservationsQuery.error ?? contactsQuery.error

  return <><div className="section-heading"><div><p className="eyebrow">Authorized lodge</p><h2>Reservations</h2></div></div>
    <article className="panel"><h3>New reservation</h3><form onSubmit={(event) => void submit(event)}>
      <div className="form-grid">
        <label>Room<select name="room" required defaultValue=""><option value="" disabled>Select room</option>{rooms.filter((room) => room.status !== 'Maintenance').map((room) => <option key={room.id} value={room.id}>{room.number} · {formatTZS(Number(room.rate) * 100)} per night</option>)}</select></label>
        <label>Guest name<input name="guestName" required maxLength={200} /></label>
        <label>Phone number<input name="guestPhone" maxLength={32} placeholder="+255" /></label>
        <label>Check-in<input name="checkIn" type="datetime-local" required /></label>
        <label>Expected checkout<input name="expectedOut" type="datetime-local" required /></label>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {reservationsQuery.error && <p className="form-error" role="alert">{getSupabaseError(reservationsQuery.error)}</p>}
      <button className="primary" type="submit" disabled={busy || rooms.length === 0}>{busy ? 'Saving…' : 'Create reservation'}</button>
    </form></article>
    <article className="panel"><h3>Reservation list</h3>
      {loadError && <p className="form-error" role="alert">{getSupabaseError(loadError)}</p>}
      {reservationsQuery.isPending ? <p>Loading reservations…</p> : <div className="table-wrap"><table><thead><tr><th>Guest</th><th>Room</th><th>Check-in</th><th>Expected checkout</th><th>Rate</th><th>Status</th><th></th></tr></thead><tbody>
        {(reservationsQuery.data ?? []).map((reservation) => {
          const contact = contacts.get(reservation.id)
          return <tr key={reservation.id}><td><b>{contact?.guest_name ?? 'Guest'}</b>{contact?.phone && <small>{contact.phone}</small>}</td><td>{roomNumbers.get(reservation.room_id) ?? reservation.room_id.slice(0, 8)}</td><td>{new Date(reservation.check_in).toLocaleString()}</td><td>{new Date(reservation.expected_out).toLocaleString()}</td><td>{formatTZS(Number(reservation.rate) * 100)}</td><td>{reservation.status}</td><td>{reservation.status === 'CONFIRMED' && <button className="secondary" type="button" disabled={busy} onClick={() => void cancel(reservation.id)}>Cancel</button>}</td></tr>
        })}
      </tbody></table></div>}
    </article>
  </>
}

function SupabaseShiftPage({ lodgeId }: { lodgeId: string }) {
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<{ expected_cash: number; counted_cash: number; difference: number } | null>(null)
  const openRequestId = useRef(crypto.randomUUID())
  const shiftQuery = useQuery({
    queryKey: ['supabase-open-shift', lodgeId],
    enabled: Boolean(supabase && lodgeId),
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data: userResult, error: userError } = await supabase.auth.getUser()
      if (userError) throw userError
      if (!userResult.user) throw new Error('Sign in before managing a staff shift.')
      const { data, error: requestError } = await supabase.from('staff_shifts')
        .select('id,opened_at,opening_cash')
        .eq('lodge_id', lodgeId)
        .eq('user_id', userResult.user.id)
        .is('closed_at', null)
        .maybeSingle()
      if (requestError) throw requestError
      return data
    }
  })

  const openShift = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    const openingCash = Number(new FormData(form).get('openingCash'))
    if (!Number.isSafeInteger(openingCash) || openingCash < 0) {
      setError('Enter a non-negative whole-number opening cash amount in TZS.')
      return
    }
    if (!supabase) {
      setError('Supabase is not configured.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const { error: requestError } = await supabase.rpc('open_staff_shift', {
        p_opening_cash: openingCash,
        p_request: openRequestId.current
      })
      if (requestError) throw requestError
      openRequestId.current = crypto.randomUUID()
      await queryClient.invalidateQueries({ queryKey: ['supabase-open-shift', lodgeId] })
    } catch (requestError) {
      setError(getSupabaseError(requestError))
    } finally {
      setBusy(false)
    }
  }

  const closeShift = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    const countedCash = Number(new FormData(form).get('countedCash'))
    const shift = shiftQuery.data
    if (!shift || !Number.isSafeInteger(countedCash) || countedCash < 0) {
      setError('Enter a non-negative whole-number counted cash amount in TZS.')
      return
    }
    if (!supabase) {
      setError('Supabase is not configured.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const { data, error: requestError } = await supabase.rpc('close_staff_shift', {
        p_shift: shift.id,
        p_counted_cash: countedCash
      })
      if (requestError) throw requestError
      if (!data?.[0]) throw new Error('The shift close operation did not return reconciliation results.')
      setResult(data[0])
      await queryClient.invalidateQueries({ queryKey: ['supabase-open-shift', lodgeId] })
    } catch (requestError) {
      setError(getSupabaseError(requestError))
    } finally {
      setBusy(false)
    }
  }

  return <><div className="section-heading"><div><p className="eyebrow">Authorized staff member</p><h2>Cash shift</h2></div></div>
    {shiftQuery.error && <p className="form-error" role="alert">{getSupabaseError(shiftQuery.error)}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {result && <article className="panel"><h3>Shift reconciled</h3><p>Expected cash: {formatTZS(result.expected_cash * 100)}</p><p>Counted cash: {formatTZS(result.counted_cash * 100)}</p><p>Difference: {formatTZS(result.difference * 100)}</p></article>}
    {shiftQuery.isPending ? <p>Loading shift…</p> : shiftQuery.data ? <article className="panel"><h3>Open shift</h3><p>Opened {new Date(shiftQuery.data.opened_at).toLocaleString()}</p><p>Opening cash: {formatTZS(Number(shiftQuery.data.opening_cash) * 100)}</p><form onSubmit={(event) => void closeShift(event)}><label>Counted cash (TZS)<input name="countedCash" type="number" min="0" step="1" required /></label><button className="primary" type="submit" disabled={busy}>{busy ? 'Closing…' : 'Close and reconcile shift'}</button></form></article> : <article className="panel"><h3>No open shift</h3><form onSubmit={(event) => void openShift(event)}><label>Opening cash (TZS)<input name="openingCash" type="number" min="0" step="1" required defaultValue={0} /></label><button className="primary" type="submit" disabled={busy}>{busy ? 'Opening…' : 'Open shift'}</button></form></article>}
  </>
}

function CheckInDrawer({ roomId, lodgeId, onClose, onSubmit }: { roomId: number; lodgeId: string; onClose: () => void; onSubmit: (stay: import('../types').GuestStay) => void }) {
  const rooms = useAppStore((s) => s.rooms)
  const room = rooms.find((item) => item.id === roomId)!
  const [nights, setNights] = useState(1)
  const [method, setMethod] = useState('M-Pesa')
  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    onSubmit({
      id: crypto.randomUUID(), lodgeId, roomId, guestName: String(data.get('name')),
      phone: String(data.get('phone')), idType: String(data.get('idType')) as import('../types').GuestStay['idType'],
      idNumber: String(data.get('idNumber')), nationality: String(data.get('nationality')),
      residence: String(data.get('residence')), purpose: String(data.get('purpose')),
      nights, nightlyRateMinor: room.rateMinor, amountPaidMinor: Number(data.get('amountPaid') || 0) * 100,
      method, checkedInAt: new Date().toISOString()
    })
  }
  return <div className="drawer-backdrop" role="presentation"><aside className="drawer"><div className="drawer-head"><div><p className="eyebrow">Room {room.number}</p><h2>Guest check-in</h2></div><button className="icon-button" onClick={onClose}><X size={18} /></button></div><form onSubmit={submit}>
    <div className="form-grid"><label>Full name<input name="name" required /></label><label>Phone number<input name="phone" required placeholder="+255" /></label><label>ID type<select name="idType"><option>NIDA</option><option>Voter ID</option><option>Passport</option><option>Driving License</option></select></label><label>ID number<input name="idNumber" required /></label><label>Nationality<input name="nationality" defaultValue="Tanzania" /></label><label>Residence<input name="residence" /></label><label>Purpose of visit<input name="purpose" /></label><label>Number of nights<input type="number" min="1" max="365" value={nights} onChange={(e) => setNights(Number(e.target.value))} /></label><label>Payment method<select value={method} onChange={(e) => setMethod(e.target.value)}><option>Cash</option><option>M-Pesa</option><option>Mixx by Yas</option><option>Airtel Money</option><option>HaloPesa</option><option>Bank transfer</option><option>Card</option></select></label><label>Amount paid (TZS)<input name="amountPaid" type="number" min="0" /></label></div><div className="drawer-total"><span>Estimated room charge</span><strong>{formatTZS(room.rateMinor * nights)}</strong></div><button className="primary wide" type="submit">Confirm check-in</button>
  </form></aside></div>
}

type SupabaseRoom = Database['public']['Tables']['rooms']['Row']

function SupabaseCheckInDrawer({ room, onClose, onComplete }: { room: SupabaseRoom; onClose: () => void; onComplete: () => Promise<void> }) {
  const checkInRequestId = useRef(crypto.randomUUID())
  const paymentRequestId = useRef(crypto.randomUUID())
  const [nights, setNights] = useState(1)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase) {
      setError('Supabase is not configured.')
      return
    }
    const formData = new FormData(event.currentTarget)
    const paid = Number(formData.get('amountPaid') || 0)
    if (!Number.isSafeInteger(paid) || paid < 0 || !Number.isInteger(nights) || nights < 1 || nights > 365) {
      setError('Enter a valid integer payment and stay duration.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const { data, error: checkInError } = await supabase.rpc('check_in_with_payment', {
        p_room: room.id,
        p_name: String(formData.get('name') ?? '').trim(),
        p_phone: String(formData.get('phone') ?? '').trim(),
        p_id_type: String(formData.get('idType') ?? ''),
        p_id_number: String(formData.get('idNumber') ?? '').trim(),
        p_residence: String(formData.get('residence') ?? ''),
        p_nationality: String(formData.get('nationality') ?? ''),
        p_purpose: String(formData.get('purpose') ?? ''),
        p_nights: nights,
        p_checkin_request: checkInRequestId.current,
        p_amount: paid,
        p_method: paid > 0 ? String(formData.get('method') ?? '') : null,
        p_payment_request: paid > 0 ? paymentRequestId.current : null
      })
      if (checkInError) throw checkInError
      if (!data?.[0]?.stay_id || (paid > 0 && !data[0].payment_id)) {
        throw new Error('The check-in transaction did not return the expected stay and payment records.')
      }
      await onComplete()
    } catch (requestError) {
      setError(getSupabaseError(requestError))
    } finally {
      setBusy(false)
    }
  }

  return <div className="drawer-backdrop" role="presentation"><aside className="drawer"><div className="drawer-head"><div><p className="eyebrow">Room {room.number}</p><h2>Guest check-in</h2></div><button className="icon-button" onClick={onClose}><X size={18} /></button></div><form onSubmit={(event) => void submit(event)}>
    <div className="form-grid"><label>Full name<input name="name" required maxLength={200} /></label><label>Phone number<input name="phone" required maxLength={32} placeholder="+255" /></label><label>ID type<select name="idType"><option>NIDA</option><option>Voter ID</option><option>Passport</option><option>Driving License</option></select></label><label>ID number<input name="idNumber" required maxLength={100} /></label><label>Nationality<input name="nationality" defaultValue="Tanzania" /></label><label>Residence<input name="residence" /></label><label>Purpose of visit<input name="purpose" /></label><label>Number of nights<input type="number" min="1" max="365" value={nights} onChange={(event) => setNights(Number(event.target.value))} /></label><label>Payment method<select name="method"><option>Cash</option><option>M-Pesa</option><option>Mixx by Yas</option><option>Airtel Money</option><option>HaloPesa</option><option>Bank transfer</option><option>Card</option></select></label><label>Amount paid (TZS)<input name="amountPaid" type="number" min="0" step="1" defaultValue={0} /></label></div><div className="drawer-total"><span>Estimated booked value</span><strong>{formatTZS(Number(room.rate) * nights * 100)}</strong></div>{error && <p className="form-error" role="alert">{error}</p>}<button className="primary wide" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Confirm check-in'}</button>
  </form></aside></div>
}

function UnauthorizedPage() {
  return <main className="error-page"><ShieldAlert size={40} /><h1>Unauthorized access</h1><p>Your role does not have permission to view this workspace.</p><a href="/login">Return to login</a></main>
}

export default function App() {
  return <>
    <AuthSync />
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<OwnerRegistrationRequestPage />} />
      <Route path="/set-password" element={<SetPasswordPage />} />
      <Route path="/registration-status" element={<ProtectedLayout allowed={['LODGE_OWNER']} />} />
      <Route path="/unauthorized" element={<UnauthorizedPage />} />
      <Route path="/admin/*" element={<ProtectedLayout allowed={['SYSTEM_ADMIN']} />} />
      <Route path="/reception/*" element={<ProtectedLayout allowed={['RECEPTIONIST']} />} />
      <Route path="/owner/*" element={<ProtectedLayout allowed={['LODGE_OWNER']} />} />
      <Route path="/council/*" element={<ProtectedLayout allowed={['COUNCIL_OFFICER']} />} />
      <Route path="/tra/*" element={<ProtectedLayout allowed={['TRA_OFFICER']} />} />
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  </>
}
