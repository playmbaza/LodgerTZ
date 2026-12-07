import { CountryField } from '../components/CountryField'
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { BarChart3, BedDouble, Building2, ClipboardCheck, DollarSign, FileText, Globe2, LayoutDashboard, LogOut, Menu, Moon, ReceiptText, Search, ShieldAlert, Sun, Users, WalletCards, X } from 'lucide-react'
import { useAppStore } from '../stores/appStore'
import type { Role } from '../types'
import type { Database } from '../types/database'
import { formatTZS } from '../lib/money'
import { fetchAuthProfile, getSupabaseError, isSupabaseConfigured, supabase } from '../lib/supabase'
import { ComingSoon } from '../components/ComingSoon'
import type { DirectoryLodge } from './portal/LodgeDirectory'
import { StatusPill } from '../components/StatusPill'
import { shortId } from '../lib/format'
import { ShellSkeleton, SkeletonCard, SkeletonRoomGrid, SkeletonTable } from '../components/Skeleton'
import { Kpi } from '../components/Kpi'
import { AuthLayout } from '../components/AuthLayout'
import { PasswordField, SelectField, SubmitButton, TextField } from '../components/FormField'
import { Drawer } from '../components/Drawer'
import { ReceiptsPage, ReceptionPaymentsPage } from './reception/PaymentCollection'
import { ReservationsPage, ShiftPage } from './reception/ReservationsAndShift'

// Role portals are loaded on demand so the login and registration shell stays small.
// Keep every portal behind this boundary; eager imports here push recharts-scale
// dependencies back into the startup bundle. The reception workspace is lazy too;
// its suspends are caught by the outer <Suspense> around <Routes>.
const SystemAdminPortal = lazy(() => import('./SystemAdminPortal').then((module) => ({ default: module.SystemAdminPortal })))
const LodgeDirectory = lazy(() => import('./portal/LodgeDirectory').then((module) => ({ default: module.LodgeDirectory })))
const LevyPage = lazy(() => import('./council/CouncilWorkspace').then((module) => ({ default: module.LevyPage })))
const CollectionsPage = lazy(() => import('./council/CouncilWorkspace').then((module) => ({ default: module.CollectionsPage })))
const InspectionsPage = lazy(() => import('./council/CouncilWorkspace').then((module) => ({ default: module.InspectionsPage })))
const OwnerRoomsPage = lazy(() => import('./owner/OwnerWorkspace').then((module) => ({ default: module.OwnerRoomsPage })))
const OwnerCompliancePage = lazy(() => import('./owner/OwnerWorkspace').then((module) => ({ default: module.OwnerCompliancePage })))
const OwnerStaffLogsPage = lazy(() => import('./owner/OwnerWorkspace').then((module) => ({ default: module.OwnerStaffLogsPage })))
const OwnerReportsPage = lazy(() => import('./owner/OwnerWorkspace').then((module) => ({ default: module.OwnerReportsPage })))
const OwnerSettingsPage = lazy(() => import('./owner/OwnerWorkspace').then((module) => ({ default: module.OwnerSettingsPage })))
const TraAnalyticsPage = lazy(() => import('./tra/TraWorkspace').then((module) => ({ default: module.TraAnalyticsPage })))
const TraFiscalizationPage = lazy(() => import('./tra/TraWorkspace').then((module) => ({ default: module.TraFiscalizationPage })))
const TraAuditsPage = lazy(() => import('./tra/TraWorkspace').then((module) => ({ default: module.TraAuditsPage })))
const OwnerOnboardingPage = lazy(() => import('./OwnerRegistration').then((module) => ({ default: module.OwnerOnboardingPage })))
const OwnerStaffPage = lazy(() => import('./OwnerRegistration').then((module) => ({ default: module.OwnerStaffPage })))
const SetPasswordPage = lazy(() => import('./OwnerRegistration').then((module) => ({ default: module.SetPasswordPage })))
const ReceptionDashboard = lazy(() => import('./reception/ReceptionWorkspace').then((module) => ({ default: module.ReceptionDashboard })))
const ReceptionRoomsPage = lazy(() => import('./reception/ReceptionWorkspace').then((module) => ({ default: module.ReceptionRoomsPage })))
const GuestRegisterPage = lazy(() => import('./reception/ReceptionWorkspace').then((module) => ({ default: module.GuestRegisterPage })))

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

const supportedBackendRoutes: Record<Role, string[]> = {
  SYSTEM_ADMIN: [
    '/admin/dashboard', '/admin/users', '/admin/approvals', '/admin/lodges',
    '/admin/government', '/admin/tra', '/admin/permissions', '/admin/locations',
    '/admin/app-management', '/admin/integrations', '/admin/notifications',
    '/admin/audit-logs', '/admin/system-health', '/admin/settings'
  ],
  RECEPTIONIST: ['/reception/dashboard', '/reception/rooms', '/reception/ledger', '/reception/payments', '/reception/reservations', '/reception/receipts', '/reception/shift'],
  LODGE_OWNER: ['/owner/dashboard', '/owner/guest-ledger', '/owner/revenue', '/owner/staff', '/owner/rooms', '/owner/staff-logs', '/owner/compliance', '/owner/reports', '/owner/settings'],
  COUNCIL_OFFICER: ['/council/dashboard', '/council/lodges', '/council/levies', '/council/collections', '/council/inspections'],
  TRA_OFFICER: ['/tra/dashboard', '/tra/taxpayers', '/tra/analytics', '/tra/fiscalization', '/tra/audits']
}

const roleHome: Record<Role, string> = {
  SYSTEM_ADMIN: '/admin/dashboard',
  RECEPTIONIST: '/reception/dashboard', LODGE_OWNER: '/owner/dashboard',
  COUNCIL_OFFICER: '/council/dashboard', TRA_OFFICER: '/tra/dashboard'
}

function LoginPage() {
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
      setError('Supabase authentication is not configured. Contact your administrator.')
      return
    }
    const form = new FormData(event.currentTarget)
    const rawIdentifier = String(form.get('identifier') ?? '').trim()
    const compactPhone = rawIdentifier.replace(/[\s()-]/g, '')
    const loginId = rawIdentifier.includes('@') ? rawIdentifier
      : /^0[67]\d{8}$/.test(compactPhone) ? '+255' + compactPhone.slice(1)
      : /^255[67]\d{8}$/.test(compactPhone) ? '+' + compactPhone
      : compactPhone
    const password = String(form.get('password') ?? '')
    const nextErrors = {
      identifier: loginId ? undefined : 'Enter your email or phone number.',
      password: password ? undefined : 'Enter your password.'
    }
    setFieldErrors(nextErrors)
    if (nextErrors.identifier || nextErrors.password) return
    setBusy(true)
    try {
      const credentials = loginId.includes('@')
        ? { email: loginId, password }
        : { phone: loginId, password }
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
      title="Sign in"
      footer={<>Accounts are created by an administrator. Contact your office if you need access.</>}
    >
      {!isSupabaseConfigured && <p className="form-error" role="alert">Authentication is not configured. Contact your administrator.</p>}
      <form className="auth-form" onSubmit={signIn} noValidate>
        <TextField
          name="identifier"
          label="Email or phone number"
          type="text"
          autoComplete="username"
          placeholder="you@example.com"
          value={identifier}
          onChange={(event) => { setIdentifier(event.target.value); if (fieldErrors.identifier) setFieldErrors((prev) => ({ ...prev, identifier: undefined })) }}
          onBlur={(event) => setFieldErrors((prev) => ({ ...prev, identifier: event.target.value.trim() ? undefined : 'Enter your email or phone number.' }))}
          error={fieldErrors.identifier}
        />
        <PasswordField
          name="password"
          label="Password"
          autoComplete="current-password"
          placeholder="Enter password"
          onBlur={(event) => setFieldErrors((prev) => ({ ...prev, password: event.target.value ? undefined : 'Enter your password.' }))}
          error={fieldErrors.password}
        />
        <div className="login-options">
          <label className="checkbox"><input type="checkbox" /> Remember me</label>
          <button type="button" className="link-button" onClick={() => void sendPasswordReset()}>Forgot password?</button>
        </div>
        <SubmitButton busy={busy} disabled={!isSupabaseConfigured} idle="Sign in" pending="Signing in…" />
      </form>
      {(error || authError) && <p className="form-error" role="alert">{error || authError}</p>}
    </AuthLayout>
  )
}

function ProtectedLayout({ allowed }: { allowed: Role[] }) {
  const role = useAppStore((s) => s.role)
  const accountStatus = useAppStore((s) => s.accountStatus)
  const authReady = useAppStore((s) => s.authReady)
  const authError = useAppStore((s) => s.authError)
  const setAuthError = useAppStore((s) => s.setAuthError)
  const logout = useAppStore((s) => s.logout)
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const location = useLocation()
  const [menuOpen, setMenuOpen] = useState(false)
  const [dark, setDark] = useState(localStorage.getItem('ll-theme') === 'dark')
  const { i18n, t } = useTranslation()

  useEffect(() => {
    document.documentElement.className = dark ? 'dark' : ''
  }, [dark])
  if (isSupabaseConfigured && !authReady) return <ShellSkeleton />
  if (!role) return <Navigate to="/login" replace />
  if (!allowed.includes(role)) return <Navigate to="/unauthorized" replace />
  if (role === 'LODGE_OWNER' && accountStatus && accountStatus !== 'ACTIVE' &&
    location.pathname !== '/registration-status' && location.pathname !== '/owner/onboarding') {
    return <Navigate to="/owner/onboarding" replace />
  }
  if (role === 'LODGE_OWNER' && accountStatus === 'ACTIVE' && location.pathname === '/owner/onboarding') {
    return <Navigate to="/owner/dashboard" replace />
  }
  const links = role === 'LODGE_OWNER' && accountStatus && accountStatus !== 'ACTIVE'
    ? [{ label: 'Registration status', to: '/owner/onboarding', icon: ClipboardCheck }]
    : roleLinks[role]
  const localizedLinks = role === 'SYSTEM_ADMIN'
    ? links.map((link) => ({ ...link, label: t(`adminNav.${link.to.split('/').pop()}`) }))
    : links
  const title = localizedLinks.find((link) => location.pathname === link.to)?.label ?? 'Workspace'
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
    navigate('/login')
  }

  if (role === 'LODGE_OWNER' && location.pathname === '/owner/onboarding') return <OwnerOnboardingPage />
  if (role === 'LODGE_OWNER' && location.pathname === '/registration-status') {
    return <Navigate to="/owner/onboarding" replace />
  }

  return (
    <div className="app-shell">
      {menuOpen && <button className="backdrop" aria-label="Close navigation" onClick={() => setMenuOpen(false)} />}
      <aside className={menuOpen ? 'sidebar open' : 'sidebar'}>
        <div className="brand sidebar-brand"><span className="brand-mark">LL</span><div><b>LodgeLedger</b><em>TZ</em></div><button className="icon-button close-menu" onClick={() => setMenuOpen(false)}><X size={18} /></button></div>
        <nav>{localizedLinks.map(({ label, to, icon: Icon }) => {
          const connected = !isSupabaseConfigured || to === '/owner/onboarding' || (role !== null && supportedBackendRoutes[role].includes(to))
          return <button key={to} className={location.pathname === to ? 'nav-link active' : 'nav-link'} onClick={() => { navigate(to); setMenuOpen(false) }}><Icon size={18} /><span>{label}</span>{!connected && <em className="soon-tag">Soon</em>}</button>
        })}</nav>
        <div className="sidebar-foot"><span className="status-dot" /> Authenticated workspace</div>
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


function PortalPage() {
  const role = useAppStore((s) => s.role)
  const lodgeId = useAppStore((s) => s.lodgeId)
  const [selectedRoom, setSelectedRoom] = useState<string | null>(null)
  const [operationError, setOperationError] = useState<string | null>(null)
  const queryClient = useQueryClient()
  const location = useLocation()
  const backendMode = isSupabaseConfigured && role !== null
  const ownerStaffRoute = backendMode && role === 'LODGE_OWNER' && location.pathname === '/owner/staff'
  const dbRoomsQuery = useQuery({
    queryKey: ['supabase-rooms', lodgeId],
    enabled: backendMode && role === 'RECEPTIONIST',
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase.from('rooms').select('id,lodge_id,number,room_type,rate,status,max_occupancy,additional_guest_charge').eq('lodge_id', lodgeId).order('number')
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
      const { data, error } = await supabase.from('guests').select('id,full_name,nationality,residence').in('id', stayGuestIds)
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
  if (!backendMode || !role) {
    return <article className="panel"><h2>Supabase is required</h2><p>Sign in with an authorized account to view live records.</p></article>
  }
  if (backendMode && role && !supportedBackendRoutes[role].includes(location.pathname)) {
    return <ComingSoon title="Not connected yet" description="This page will show live lodge data once it is connected. Nothing here is out of date." />
  }

  if (backendMode && role === 'RECEPTIONIST') {
    if (location.pathname === '/reception/dashboard') return <ReceptionDashboard lodgeId={lodgeId} />
    if (location.pathname === '/reception/rooms') return <ReceptionRoomsPage lodgeId={lodgeId} />
    if (location.pathname === '/reception/ledger') return <GuestRegisterPage lodgeId={lodgeId} />
    if (location.pathname === '/reception/payments') return <ReceptionPaymentsPage lodgeId={lodgeId} />
    if (location.pathname === '/reception/receipts') return <ReceiptsPage lodgeId={lodgeId} />
    if (location.pathname === '/reception/reservations') return <ReservationsPage lodgeId={lodgeId} />
    if (location.pathname === '/reception/shift') return <ShiftPage lodgeId={lodgeId} />
  }

  if (location.pathname.endsWith('/rooms') && role === 'RECEPTIONIST') {
    const remoteRooms = dbRoomsQuery.data ?? []
    const remoteStays = dbStaysQuery.data ?? []
    const loadError = dbRoomsQuery.error ?? dbStaysQuery.error
    const selectedDbRoom = remoteRooms.find((room) => room.id === selectedRoom)
    const setRemoteRoomAction = async (room: typeof remoteRooms[number], stay?: typeof remoteStays[number]) => {
      if (!supabase || loadError || dbStaysQuery.isPending) return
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
      {dbRoomsQuery.isPending ? <SkeletonRoomGrid /> : <div className="room-grid">{remoteRooms.map((room) => {
        const stay = remoteStays.find((item) => item.room_id === room.id && !item.check_out)
        return <article className="room-card" key={room.id}><div className="room-card-head"><span>{room.number}</span><StatusPill value={room.status} /></div><p>{room.room_type}</p><strong>{formatTZS(Number(room.rate) * 100)}</strong><small>per night</small><button disabled={dbStaysQuery.isPending || Boolean(loadError) || (!stay && room.status !== 'Needs Cleaning' && room.status !== 'Available')} onClick={() => void setRemoteRoomAction(room, stay)}>{stay ? 'Check out' : room.status === 'Needs Cleaning' ? 'Mark clean' : room.status === 'Available' ? 'Check in' : 'Unavailable'}</button></article>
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

  if (backendMode && role === 'TRA_OFFICER') {
    if (location.pathname === '/tra/analytics') return <TraAnalyticsPage />
    if (location.pathname === '/tra/fiscalization') return <TraFiscalizationPage />
    if (location.pathname === '/tra/audits') return <TraAuditsPage />
  }

  if (backendMode && role === 'LODGE_OWNER') {
    if (location.pathname === '/owner/rooms') return <OwnerRoomsPage lodgeId={lodgeId} />
    if (location.pathname === '/owner/staff-logs') return <OwnerStaffLogsPage lodgeId={lodgeId} />
    if (location.pathname === '/owner/compliance') return <OwnerCompliancePage lodgeId={lodgeId} />
    if (location.pathname === '/owner/reports') return <OwnerReportsPage lodgeId={lodgeId} />
    if (location.pathname === '/owner/settings') return <OwnerSettingsPage lodgeId={lodgeId} />
  }

  if (backendMode && role === 'COUNCIL_OFFICER') {
    if (location.pathname === '/council/levies') return <LevyPage />
    if (location.pathname === '/council/collections') return <CollectionsPage />
    if (location.pathname === '/council/inspections') return <InspectionsPage />
  }

  if (location.pathname.includes('/lodges') || location.pathname.includes('/taxpayers')) {
    return <LodgeDirectory
      title={role === 'TRA_OFFICER' ? 'Taxpayer directory' : 'Registered lodges'}
      noun={role === 'TRA_OFFICER' ? 'taxpayers' : 'lodges'}
      lodges={dbLodgesQuery.data as DirectoryLodge[] | undefined}
      pending={dbLodgesQuery.isPending}
      error={dbLodgesQuery.error ? getSupabaseError(dbLodgesQuery.error) : null}
    />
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
      return <article className="panel"><div className="panel-head"><h2>{location.pathname.endsWith('/payments') ? 'Payment reconciliation' : location.pathname.endsWith('/receipts') ? 'Stay payment summary' : 'Guest ledger'}</h2><span className="access-note">{role === 'LODGE_OWNER' ? 'Guest identities are restricted' : 'Authorized lodge records'}</span></div>
        {loadError && <p className="form-error" role="alert">{getSupabaseError(loadError)}</p>}
        {loadError ? null : dbStaysQuery.isPending || dbPaymentsQuery.isPending || (role === 'RECEPTIONIST' && stayGuestIds.length > 0 && dbGuestsQuery.isPending) ? <SkeletonTable columns={8} /> : <div className="table-wrap"><table><thead><tr><th>Guest</th><th>Room ID</th><th>Nights</th><th>Payment method</th><th>Booked value</th><th>Paid</th><th>Balance</th><th>Status</th></tr></thead><tbody>{(dbStaysQuery.data ?? []).map((stay) => {
          const guest = guestNames.get(stay.guest_id)
          const payment = paymentsByStay.get(stay.id)
          return <tr key={stay.id}><td><b>{role === 'RECEPTIONIST' ? guest?.full_name ?? 'Guest record' : 'Guest identity restricted'}</b>{role === 'RECEPTIONIST' && (guest?.nationality || guest?.residence) && <small>{[guest.nationality && `Citizenship: ${guest.nationality}`, guest.residence && `Residence: ${guest.residence}`].filter(Boolean).join(' · ')}</small>}</td><td><span title={stay.room_id}>{shortId(stay.room_id)}</span></td><td>{stay.nights}</td><td>{payment?.methods.size ? [...payment.methods].join(', ') : 'Not paid'}</td><td>{formatTZS(Number(stay.rate) * Number(stay.nights) * 100)}</td><td>{formatTZS((payment?.amount ?? 0) * 100)}</td><td>{formatTZS((Number(stay.rate) * Number(stay.nights) - (payment?.amount ?? 0)) * 100)}</td><td><span className={stay.check_out ? 'status needs-cleaning' : 'status occupied'}>{stay.check_out ? 'Checked out' : 'Active'}</span></td></tr>
        })}</tbody></table></div>}
      </article>
    }
  }

  if (backendMode && role === 'RECEPTIONIST' && location.pathname === '/reception/reservations') {
    return <SupabaseReservationsPage lodgeId={lodgeId} rooms={dbRoomsQuery.data ?? []} />
  }
  if (backendMode && role === 'RECEPTIONIST' && location.pathname === '/reception/shift') {
    return <SupabaseShiftPage lodgeId={lodgeId} />
  }

  if (role === 'COUNCIL_OFFICER') {
    const rows = dashboardQuery.data ?? []
    const totalRooms = rows.reduce((sum, item) => sum + Number(item.rooms), 0)
    const occupied = rows.reduce((sum, item) => sum + Number(item.occupied), 0)
    const booked = rows.reduce((sum, item) => sum + Number(item.booked_turnover), 0)
    return <>{dashboardQuery.error && <p className="form-error" role="alert">{getSupabaseError(dashboardQuery.error)}</p>}<div className="kpi-grid"><Kpi label="Authorized lodges" value={String(rows.length)} /><Kpi label="Rooms" value={String(totalRooms)} /><Kpi label="Occupied rooms" value={String(occupied)} /><Kpi label="Booked turnover" value={formatTZS(booked * 100)} note="Aggregate · not a verified levy" /></div><article className="panel"><h2>Authorized jurisdiction overview</h2><div className="table-wrap"><table><thead><tr><th>Lodge</th><th>Rooms</th><th>Occupied</th><th>Booked turnover</th><th>Collected</th></tr></thead><tbody>{rows.map((item) => <tr key={item.lodge_id}><td>{item.lodge_name}</td><td>{item.rooms}</td><td>{item.occupied}</td><td>{formatTZS(Number(item.booked_turnover) * 100)}</td><td>{formatTZS(Number(item.cash_collected) * 100)}</td></tr>)}</tbody></table></div></article></>
  }
  if (role === 'TRA_OFFICER') {
    const rows = dashboardQuery.data ?? []
    const turnover = rows.reduce((sum, item) => sum + Number(item.booked_turnover), 0)
    const nights = rows.reduce((sum, item) => sum + Number(item.booked_nights), 0)
    return <>{dashboardQuery.error && <p className="form-error" role="alert">{getSupabaseError(dashboardQuery.error)}</p>}<div className="kpi-grid"><Kpi label="Authorized taxpayers" value={String(rows.length)} /><Kpi label="Logged guest nights" value={String(nights)} /><Kpi label="Booked turnover" value={formatTZS(turnover * 100)} note="Recorded, not verified" /><Kpi label="Tax assessment" value="Not calculated" note="No verified statutory configuration" /></div><article className="panel"><h2>Authorized taxpayer directory</h2><p className="warning-text">Turnover metrics are review indicators, not tax findings.</p><div className="table-wrap"><table><thead><tr><th>Business</th><th>Rooms</th><th>Occupied</th><th>Guest nights</th><th>Booked turnover</th></tr></thead><tbody>{rows.map((item) => <tr key={item.lodge_id}><td>{item.lodge_name}</td><td>{item.rooms}</td><td>{item.occupied}</td><td>{item.booked_nights}</td><td>{formatTZS(Number(item.booked_turnover) * 100)}</td></tr>)}</tbody></table></div></article></>
  }

  if (role === 'RECEPTIONIST') {
    const remoteRooms = dbRoomsQuery.data ?? []
    const remoteStays = dbStaysQuery.data ?? []
    const bookedValue = remoteStays.reduce((sum, stay) => sum + Number(stay.rate) * Number(stay.nights), 0)
    const collected = (dbPaymentsQuery.data ?? []).reduce((sum, payment) => sum + Number(payment.amount), 0)
    const occupiedRooms = remoteRooms.filter((room) => room.status === 'Occupied').length
    const requestError = dbRoomsQuery.error ?? dbStaysQuery.error ?? dbPaymentsQuery.error
    if (requestError) return <p className="form-error" role="alert">{getSupabaseError(requestError)}</p>
    return <><div className="kpi-grid"><Kpi label="Occupied rooms" value={`${occupiedRooms} / ${remoteRooms.length}`} /><Kpi label="Recorded booked value" value={formatTZS(bookedValue * 100)} /><Kpi label="Payments collected" value={formatTZS(collected * 100)} /><Kpi label="Active guest stays" value={String(remoteStays.filter((stay) => !stay.check_out).length)} /></div><article className="panel"><h2>Reception operations</h2><p>Room status, stay records and payment totals are loaded under your assigned lodge access.</p></article></>
  }
  if (role === 'LODGE_OWNER') {
    const row = (dashboardQuery.data ?? []).find((item) => item.lodge_id === lodgeId)
    if (dashboardQuery.error) return <p className="form-error" role="alert">{getSupabaseError(dashboardQuery.error)}</p>
    return <><div className="kpi-grid"><Kpi label="Monthly booked turnover" value={formatTZS(Number(row?.booked_turnover ?? 0) * 100)} /><Kpi label="Cash collected" value={formatTZS(Number(row?.cash_collected ?? 0) * 100)} /><Kpi label="Occupancy" value={`${row?.rooms ? Math.round(Number(row.occupied) / Number(row.rooms) * 100) : 0}%`} /><Kpi label="Active stays" value={String(row?.occupied ?? 0)} /><Kpi label="Guest nights" value={String(row?.booked_nights ?? 0)} /><Kpi label="Tax calculations" value="Not configured" note="Requires verified statutory rules" /></div><article className="panel"><div className="panel-head"><h2>Monthly operational summary</h2><span className="status active-status">Supabase data</span></div><p>Booked turnover and collected payments are separate measures. Government obligations are not calculated or submitted.</p></article></>
  }
  return <ComingSoon title="Not connected yet" description="This page will show live lodge data once it is connected." />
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
      <SubmitButton busy={busy} disabled={rooms.length === 0} className="primary" idle="Create reservation" pending="Saving…" />
    </form></article>
    <article className="panel"><h3>Reservation list</h3>
      {loadError && <p className="form-error" role="alert">{getSupabaseError(loadError)}</p>}
      {reservationsQuery.isPending ? <SkeletonTable columns={7} /> : <div className="table-wrap"><table><thead><tr><th>Guest</th><th>Room</th><th>Check-in</th><th>Expected checkout</th><th>Rate</th><th>Status</th><th></th></tr></thead><tbody>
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
    {shiftQuery.isPending ? <SkeletonCard lines={2} /> : shiftQuery.data ? <article className="panel"><h3>Open shift</h3><p>Opened {new Date(shiftQuery.data.opened_at).toLocaleString()}</p><p>Opening cash: {formatTZS(Number(shiftQuery.data.opening_cash) * 100)}</p><form onSubmit={(event) => void closeShift(event)}><label>Counted cash (TZS)<input name="countedCash" type="number" min="0" step="1" required /></label><SubmitButton busy={busy} className="primary" idle="Close and reconcile shift" pending="Closing…" /></form></article> : <article className="panel"><h3>No open shift</h3><form onSubmit={(event) => void openShift(event)}><label>Opening cash (TZS)<input name="openingCash" type="number" min="0" step="1" required defaultValue={0} /></label><SubmitButton busy={busy} className="primary" idle="Open shift" pending="Opening…" /></form></article>}
  </>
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
    const rawPhone = String(formData.get('phone') ?? '').trim().replace(/[\s()-]/g, '')
    const phone = /^0[67]\d{8}$/.test(rawPhone) ? '+255' + rawPhone.slice(1)
      : /^255[67]\d{8}$/.test(rawPhone) ? '+' + rawPhone : rawPhone
    if (!/^\+[1-9]\d{6,14}$/.test(phone)) {
      setError('Enter a valid mobile number with country code, for example +255754123456.')
      return
    }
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
        p_phone: phone,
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

  return (
    <Drawer
      eyebrow={`Room ${room.number}`}
      title="Guest check-in"
      onClose={onClose}
      footer={<>
        <button type="button" className="secondary" onClick={onClose}>Cancel</button>
        <SubmitButton busy={busy} form="checkin-form" className="primary" idle="Confirm check-in" pending="Saving…" />
      </>}
    >
      <form id="checkin-form" className="form-grid" onSubmit={(event) => void submit(event)}>
        <TextField name="name" label="Full name" required maxLength={200} autoComplete="off" />
        <TextField name="phone" type="tel" label="Phone number" required maxLength={32} placeholder="+255 700 000 000" autoComplete="off" />
        <SelectField name="idType" label="ID type" options={['NIDA', 'Voter ID', 'Passport', 'Driving License']} />
        <TextField name="idNumber" label="ID number" required maxLength={100} autoComplete="off" />
        <CountryField name="nationality" label="Citizenship / Nationality" />
        <CountryField name="residence" label="Country of residence" />
        <TextField name="purpose" label="Purpose of visit" />
        <TextField type="number" min={1} max={365} label="Number of nights" value={nights} onChange={(event) => setNights(Number(event.target.value))} />
        <SelectField name="method" label="Payment method" options={['Cash', 'M-Pesa', 'Mixx by Yas', 'Airtel Money', 'HaloPesa', 'Bank transfer', 'Card']} />
        <TextField name="amountPaid" type="number" min={0} step={1} label="Amount paid (TZS)" defaultValue={0} />
      </form>
      <div className="drawer-total"><span>Estimated booked value</span><strong>{formatTZS(Number(room.rate) * nights * 100)}</strong></div>
      {error && <p className="form-error" role="alert">{error}</p>}
    </Drawer>
  )
}

function UnauthorizedPage() {
  return <main className="error-page"><ShieldAlert size={40} /><h1>Unauthorized access</h1><p>Your role does not have permission to view this workspace.</p><a href="/login">Return to login</a></main>
}

export default function App() {
  return <>
    <AuthSync />
    <Suspense fallback={<ShellSkeleton />}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<Navigate to="/login" replace />} />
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
    </Suspense>
  </>
}
