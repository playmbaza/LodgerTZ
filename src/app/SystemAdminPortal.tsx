import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { getSupabaseError, supabase } from '../lib/supabase'
import { selectTotpFactor } from '../lib/mfa'
import { AuthLayout } from '../components/AuthLayout'
import { SubmitButton, TextField } from '../components/FormField'
import { Kpi } from '../components/Kpi'
import { EmptyState } from '../components/EmptyState'
import { StatusPill } from '../components/StatusPill'
import { Drawer } from '../components/Drawer'
import { Search } from 'lucide-react'
import { SettingEditor } from '../components/SettingEditor'
import { humanize, shortId, targetLabel, formatSettingValue, settingKind } from '../lib/format'
import { SkeletonKpiRow, SkeletonTable } from '../components/Skeleton'

const adminSections = [
  ['dashboard', 'Dashboard'],
  ['users', 'Users'],
  ['approvals', 'Approvals'],
  ['lodges', 'Lodges'],
  ['government', 'Government'],
  ['tra', 'TRA'],
  ['permissions', 'Permissions'],
  ['locations', 'Locations'],
  ['app-management', 'App management'],
  ['integrations', 'Integrations'],
  ['notifications', 'Notifications'],
  ['audit-logs', 'Audit logs'],
  ['system-health', 'System health'],
  ['settings', 'Settings']
] as const

const dashboardSchema = z.object({
  total_lodges: z.number(),
  active_lodges: z.number(),
  pending_owner_applications: z.number(),
  total_users: z.number(),
  active_users: z.number(),
  suspended_accounts: z.number(),
  government_accounts: z.number(),
  tra_accounts: z.number(),
  lodge_owners: z.number(),
  receptionists: z.number(),
  database_health: z.string(),
  edge_function_health: z.array(z.object({
    component: z.string(),
    status: z.string(),
    checked_at: z.string()
  })),
  integration_status: z.array(z.object({ provider: z.string(), status: z.string() })),
  recent_activity: z.array(z.object({
    action: z.string(),
    target_type: z.string(),
    target_id: z.string().nullable(),
    actor_id: z.string(),
    created_at: z.string()
  }))
})

type AdminDashboard = z.infer<typeof dashboardSchema>
type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

function formatDate(value: string | null) {
  return value ? new Date(value).toLocaleString() : '—'
}

function initialsOf(name: string | null | undefined, email: string | null | undefined) {
  const source = (name ?? email ?? '?').trim()
  const parts = source.split(/\s+/).filter(Boolean)
  const letters = parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : source.slice(0, 2)
  return letters.toUpperCase()
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return <article className="panel"><div className="panel-head"><h2>{title}</h2></div>{children}</article>
}

function ErrorMessage({ children }: { children: string | null }) {
  return children ? <p className="form-error" role="alert">{children}</p> : null
}

export function AdminMfaGate({ onVerified }: { onVerified: () => void }) {
  const [mode, setMode] = useState<'loading' | 'error' | 'enroll-prompt' | 'enrolling' | 'enroll' | 'pending' | 'verify'>('loading')
  const [factorId, setFactorId] = useState('')
  const [qrCode, setQrCode] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    const prepare = async () => {
      if (!supabase) {
        setError('Supabase authentication is not configured.')
        setMode('enroll-prompt')
        return
      }
      try {
        const { data: assurance, error: assuranceError } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
        if (assuranceError) throw assuranceError
        if (assurance.currentLevel === 'aal2') {
          onVerified()
          return
        }
        const { data: factors, error: factorsError } = await supabase.auth.mfa.listFactors()
        if (factorsError) throw factorsError
        const selected = selectTotpFactor(factors.totp)
        if (selected) {
          setFactorId(selected.factor.id)
          setMode(selected.state === 'verified' ? 'verify' : 'pending')
        } else {
          setMode('enroll-prompt')
        }
      } catch (requestError) {
        if (active) {
          setError(getSupabaseError(requestError))
          setMode('error')
        }
      }
    }
    void prepare()
    return () => { active = false }
  }, [onVerified])

  const createEnrollment = async () => {
    if (!supabase) {
      throw new Error('Supabase authentication is not configured.')
    }
    const { data, error: enrollError } = await supabase.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: 'LodgeLedger system administrator'
    })
    if (enrollError) throw enrollError
    setFactorId(data.id)
    setQrCode(data.totp.qr_code)
    setMode('enroll')
  }

  const beginEnrollment = async () => {
    setBusy(true)
    setError(null)
    setMode('enrolling')
    try {
      await createEnrollment()
    } catch (requestError) {
      setError(getSupabaseError(requestError))
      setMode('enroll-prompt')
    } finally {
      setBusy(false)
    }
  }

  const restartPendingEnrollment = async () => {
    if (!supabase || !factorId) return
    setBusy(true)
    setError(null)
    setMode('enrolling')
    let pendingFactorRemoved = false
    try {
      const { error: unenrollError } = await supabase.auth.mfa.unenroll({ factorId })
      if (unenrollError) throw unenrollError
      pendingFactorRemoved = true
      setFactorId('')
      setCode('')
      await createEnrollment()
    } catch (requestError) {
      setError(getSupabaseError(requestError))
      setMode(pendingFactorRemoved ? 'enroll-prompt' : 'pending')
    } finally {
      setBusy(false)
    }
  }

  const verify = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase || !factorId || !/^\d{6}$/.test(code)) {
      setError('Enter the six-digit code from your authenticator app.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({ factorId })
      if (challengeError) throw challengeError
      const { error: verifyError } = await supabase.auth.mfa.verify({
        factorId,
        challengeId: challenge.id,
        code
      })
      if (verifyError) throw verifyError
      const { data: assurance, error: assuranceError } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
      if (assuranceError) throw assuranceError
      if (assurance.currentLevel !== 'aal2') throw new Error('MFA verification did not establish AAL2.')
      setQrCode('')
      onVerified()
    } catch (requestError) {
      setError(getSupabaseError(requestError))
    } finally {
      setBusy(false)
    }
  }

  return <AuthLayout title="Verify with MFA">
    {mode === 'loading' && <p>Checking your authenticator…</p>}
    {mode === 'error' && <p>Could not check the authenticator status. Refresh this page and try again.</p>}
    {mode === 'enrolling' && <p>Preparing a TOTP authenticator…</p>}
    {mode === 'enroll-prompt' && <>
      <p>System administrator access requires a verified authenticator factor.</p>
      <button className="primary wide" type="button" disabled={busy || !supabase} onClick={() => void beginEnrollment()}>Set up authenticator</button>
    </>}
    {mode === 'pending' && <>
      <p>An authenticator setup is pending. Enter a code if you still have its setup in your authenticator app, or restart the setup to generate a new QR code.</p>
      <button className="secondary wide" type="button" disabled={busy || !supabase} onClick={() => void restartPendingEnrollment()}>Restart authenticator setup</button>
    </>}
    {(mode === 'enroll' || mode === 'verify' || mode === 'pending') && <form onSubmit={(event) => void verify(event)}>
      {mode === 'enroll' && <>
        <p>Scan this QR code with an authenticator app. Keep it private.</p>
        <img className="mfa-qr" src={`data:image/svg+xml;utf8,${encodeURIComponent(qrCode)}`} alt="TOTP enrollment QR code" />
      </>}
      {mode === 'verify' && <p>Enter the current code from your registered authenticator app.</p>}
      {mode === 'pending' && <p>Enter the current code from the authenticator app if you already scanned the pending QR code.</p>}
      <TextField
        label="Six-digit code"
        value={code}
        onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
        inputMode="numeric"
        autoComplete="one-time-code"
        required
      />
      <SubmitButton busy={busy} disabled={code.length !== 6} idle="Verify and continue" pending="Verifying…" />
    </form>}
    <ErrorMessage>{error}</ErrorMessage>
  </AuthLayout>
}

export function SystemAdminPortal() {
  const location = useLocation()
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const section = location.pathname.split('/')[2] || 'dashboard'
  const title = adminSections.find(([key]) => key === section) ? t(`adminNav.${section}`) : undefined
  const [userSearch, setUserSearch] = useState('')
  const [userPage, setUserPage] = useState(0)
  const [userAction, setUserAction] = useState<{ id: string; name: string; status: string } | null>(null)
  const [userReason, setUserReason] = useState('')
  const [userConfirmed, setUserConfirmed] = useState(false)
  const [selectedApplication, setSelectedApplication] = useState<string | null>(null)
  const [applicationDecision, setApplicationDecision] = useState<'APPROVE' | 'REJECT' | 'NEEDS_CORRECTION' | null>(null)
  const [applicationReason, setApplicationReason] = useState('')
  const [applicationConfirmed, setApplicationConfirmed] = useState(false)
  const [settingError, setSettingError] = useState<string | null>(null)
  const [settingBusy, setSettingBusy] = useState(false)
  const [announcementBusy, setAnnouncementBusy] = useState(false)
  const [invitationMessage, setInvitationMessage] = useState<string | null>(null)
  const invitationRequestId = useRef(crypto.randomUUID())
  const [inviteRole, setInviteRole] = useState<'RECEPTIONIST' | 'COUNCIL_OFFICER' | 'TRA_OFFICER'>('RECEPTIONIST')
  const [jurisdictionLevel, setJurisdictionLevel] = useState('REGION')

  const dashboardQuery = useQuery({
    queryKey: ['admin-dashboard'],
    enabled: section === 'dashboard' || section === 'system-health',
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase.rpc('admin_dashboard')
      if (error) throw error
      return dashboardSchema.parse(data)
    }
  })
  const profilesQuery = useQuery({
    queryKey: ['admin-profiles', userSearch, userPage],
    enabled: section === 'users',
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      let request = supabase.from('profiles')
        .select('user_id,role,account_status,email,email_verified,full_name,phone,lodge_id,region,district,council,ward,employee_number,created_by,created_at', { count: 'exact' })
        .order('created_at', { ascending: false })
        .range(userPage * 25, userPage * 25 + 24)
      if (userSearch.trim()) request = request.ilike('email', `%${userSearch.trim()}%`)
      const { data, error, count } = await request
      if (error) throw error
      return { rows: data, count: count ?? 0 }
    }
  })
  const provisioningOptionsQuery = useQuery({
    queryKey: ['admin-provisioning-options'],
    enabled: ['users', 'government', 'tra', 'locations'].includes(section),
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const [lodges, institutions, offices, jurisdictions] = await Promise.all([
        supabase.from('lodges').select('id,name,status,region,district,council,ward,jurisdiction_id').eq('status', 'ACTIVE').order('name'),
        supabase.from('government_institutions').select('id,name,institution_type,verified,active').order('name'),
        supabase.from('tra_offices').select('id,name,region,district,active').order('name'),
        supabase.from('geographic_jurisdictions').select('id,parent_id,level,name,active').order('name')
      ])
      if (lodges.error) throw lodges.error
      if (institutions.error) throw institutions.error
      if (offices.error) throw offices.error
      if (jurisdictions.error) throw jurisdictions.error
      return {
        lodges: lodges.data,
        institutions: institutions.data,
        offices: offices.data,
        jurisdictions: jurisdictions.data
      }
    }
  })
  const applicationsQuery = useQuery({
    queryKey: ['admin-owner-applications'],
    enabled: section === 'approvals',
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase.from('owner_registration_applications')
        .select('id,applicant_id,owner_name,email,phone,lodge_name,region,district,council,ward,street,tin,license_no,status,submitted_at,review_reason,created_at')
        .in('status', ['PENDING_VERIFICATION', 'PENDING_APPROVAL', 'NEEDS_CORRECTION'])
        .order('created_at', { ascending: true })
      if (error) throw error
      return data
    }
  })
  const applicationIds = (applicationsQuery.data ?? []).map((application) => application.id)
  const documentsQuery = useQuery({
    queryKey: ['admin-business-documents', applicationIds],
    enabled: section === 'approvals' && applicationIds.length > 0,
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase.from('business_verification_documents')
        .select('id,application_id,document_kind,object_name,verification_status,created_at')
        .in('application_id', applicationIds)
      if (error) throw error
      return data
    }
  })
  const lodgesQuery = useQuery({
    queryKey: ['admin-lodges'],
    enabled: section === 'lodges',
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase.from('lodges')
        .select('id,name,region,district,council,ward,tin,license_no,status,jurisdiction_id')
        .order('name')
      if (error) throw error
      return data
    }
  })
  const governmentQuery = useQuery({
    queryKey: ['admin-government-assignments'],
    enabled: section === 'government',
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase.from('government_officer_assignments')
        .select('id,user_id,institution_id,jurisdiction_id,employee_number,job_title,active,verified_at')
        .order('created_at', { ascending: false })
      if (error) throw error
      return data
    }
  })
  const institutionsQuery = useQuery({
    queryKey: ['admin-government-institutions'],
    enabled: section === 'government',
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase.from('government_institutions')
        .select('id,name,institution_type,verified,active,verified_at')
        .order('name')
      if (error) throw error
      return data
    }
  })
  const traQuery = useQuery({
    queryKey: ['admin-tra-assignments'],
    enabled: section === 'tra',
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase.from('tra_officer_assignments')
        .select('id,user_id,office_id,jurisdiction_id,employee_number,job_title,active,verified_at')
        .order('created_at', { ascending: false })
      if (error) throw error
      return data
    }
  })
  const officesQuery = useQuery({
    queryKey: ['admin-tra-offices'],
    enabled: section === 'tra',
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase.from('tra_offices')
        .select('id,name,region,district,active')
        .order('name')
      if (error) throw error
      return data
    }
  })
  const permissionsQuery = useQuery({
    queryKey: ['admin-permissions'],
    enabled: section === 'permissions',
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const [permissions, roles, assigned] = await Promise.all([
        supabase.from('permissions').select('permission_key,description').order('permission_key'),
        supabase.from('role_permissions').select('role,permission_key').order('role'),
        supabase.from('user_permissions').select('user_id,permission_key,granted_by,reason,created_at').order('created_at', { ascending: false }).limit(100)
      ])
      if (permissions.error) throw permissions.error
      if (roles.error) throw roles.error
      if (assigned.error) throw assigned.error
      return { permissions: permissions.data, roles: roles.data, assigned: assigned.data }
    }
  })
  const locationsQuery = useQuery({
    queryKey: ['admin-locations'],
    enabled: section === 'locations',
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase.from('geographic_jurisdictions')
        .select('id,parent_id,level,name,code,active,created_at')
        .order('level').order('name')
      if (error) throw error
      return data
    }
  })
  const settingsQuery = useQuery({
    queryKey: ['admin-settings'],
    enabled: section === 'settings' || section === 'app-management',
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const [settings, flags] = await Promise.all([
        supabase.from('application_settings').select('setting_key,setting_value,updated_by,updated_at').order('setting_key'),
        supabase.from('feature_flags').select('flag_key,enabled,description,updated_by,updated_at').order('flag_key')
      ])
      if (settings.error) throw settings.error
      if (flags.error) throw flags.error
      return { settings: settings.data, flags: flags.data }
    }
  })
  const integrationsQuery = useQuery({
    queryKey: ['admin-integrations'],
    enabled: section === 'integrations',
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase.from('integration_events')
        .select('id,lodge_id,provider,status,created_at')
        .order('created_at', { ascending: false }).limit(100)
      if (error) throw error
      return data
    }
  })
  const announcementsQuery = useQuery({
    queryKey: ['admin-announcements'],
    enabled: section === 'notifications',
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase.from('platform_announcements')
        .select('id,title,body,audience,active,starts_at,ends_at,created_at')
        .order('created_at', { ascending: false }).limit(100)
      if (error) throw error
      return data
    }
  })
  const auditQuery = useQuery({
    queryKey: ['admin-audit-logs'],
    enabled: section === 'audit-logs',
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase.from('administrative_audit_logs')
        .select('id,actor_id,action,target_type,target_id,reason,details,created_at')
        .order('created_at', { ascending: false }).limit(100)
      if (error) throw error
      return data
    }
  })
  const healthQuery = useQuery({
    queryKey: ['admin-health-events'],
    enabled: section === 'system-health',
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase.from('system_health_events')
        .select('id,component,component_name,status,details,checked_at')
        .order('checked_at', { ascending: false }).limit(100)
      if (error) throw error
      return data
    }
  })

  const invalidateAdmin = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-profiles'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-owner-applications'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-business-documents'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-lodges'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-audit-logs'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-settings'] })
    ])
  }

  const changeUserStatus = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase || !userAction || !userReason.trim() || !userConfirmed) return
    setSettingBusy(true)
    setSettingError(null)
    try {
      const { error } = await supabase.rpc('admin_set_account_status', {
        p_user_id: userAction.id,
        p_status: userAction.status,
        p_reason: userReason.trim()
      })
      if (error) throw error
      setUserAction(null)
      setUserReason('')
      setUserConfirmed(false)
      await invalidateAdmin()
    } catch (requestError) {
      setSettingError(getSupabaseError(requestError))
    } finally {
      setSettingBusy(false)
    }
  }

  const inviteUser = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase) return
    const form = event.currentTarget
    const values = new FormData(form)
    setSettingBusy(true)
    setSettingError(null)
    setInvitationMessage(null)
    try {
      const { error } = await supabase.functions.invoke('admin-provision-user', {
        body: {
          email: String(values.get('email') ?? '').trim(),
          fullName: String(values.get('fullName') ?? '').trim(),
          role: String(values.get('role') ?? ''),
          lodgeId: String(values.get('lodgeId') ?? '') || null,
          institutionId: String(values.get('institutionId') ?? '') || null,
          jurisdictionId: String(values.get('jurisdictionId') ?? '') || null,
          officeId: String(values.get('officeId') ?? '') || null,
          employeeNumber: String(values.get('employeeNumber') ?? '').trim(),
          jobTitle: String(values.get('jobTitle') ?? '').trim(),
          reason: String(values.get('reason') ?? '').trim(),
          idempotencyKey: invitationRequestId.current
        }
      })
      if (error) throw error
      invitationRequestId.current = crypto.randomUUID()
      form.reset()
      setInvitationMessage('Invitation queued. Access is enabled only after email verification.')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-profiles'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-government-assignments'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-tra-assignments'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-audit-logs'] })
      ])
    } catch (requestError) {
      setSettingError(getSupabaseError(requestError))
    } finally {
      setSettingBusy(false)
    }
  }

  const createJurisdiction = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase) return
    const values = new FormData(event.currentTarget)
    setSettingBusy(true)
    setSettingError(null)
    try {
      const { error } = await supabase.rpc('admin_create_jurisdiction', {
        p_parent: String(values.get('parent') ?? '') || null,
        p_level: String(values.get('level') ?? ''),
        p_name: String(values.get('name') ?? '').trim(),
        p_code: String(values.get('code') ?? '').trim() || null,
        p_reason: String(values.get('reason') ?? '').trim()
      })
      if (error) throw error
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-locations'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-provisioning-options'] })
      ])
    } catch (requestError) {
      setSettingError(getSupabaseError(requestError))
    } finally {
      setSettingBusy(false)
    }
  }

  const createInstitution = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase) return
    const values = new FormData(event.currentTarget)
    setSettingBusy(true)
    setSettingError(null)
    try {
      const { error } = await supabase.rpc('admin_create_government_institution', {
        p_name: String(values.get('name') ?? '').trim(),
        p_type: String(values.get('type') ?? ''),
        p_reason: String(values.get('reason') ?? '').trim()
      })
      if (error) throw error
      await queryClient.invalidateQueries({ queryKey: ['admin-government-institutions'] })
      await queryClient.invalidateQueries({ queryKey: ['admin-provisioning-options'] })
    } catch (requestError) {
      setSettingError(getSupabaseError(requestError))
    } finally {
      setSettingBusy(false)
    }
  }

  const setInstitutionStatus = async (institutionId: string, verified: boolean, active: boolean) => {
    if (!supabase) return
    const reason = window.prompt(`Audit reason for ${active ? 'enabling' : 'disabling'} this institution:`)?.trim()
    if (!reason) return
    setSettingBusy(true)
    setSettingError(null)
    try {
      const { error } = await supabase.rpc('admin_verify_government_institution', {
        p_institution: institutionId,
        p_verified: verified,
        p_active: active,
        p_reason: reason
      })
      if (error) throw error
      await queryClient.invalidateQueries({ queryKey: ['admin-government-institutions'] })
      await queryClient.invalidateQueries({ queryKey: ['admin-provisioning-options'] })
      await queryClient.invalidateQueries({ queryKey: ['admin-audit-logs'] })
    } catch (requestError) {
      setSettingError(getSupabaseError(requestError))
    } finally {
      setSettingBusy(false)
    }
  }

  const createTraOffice = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase) return
    const values = new FormData(event.currentTarget)
    setSettingBusy(true)
    setSettingError(null)
    try {
      const { error } = await supabase.rpc('admin_create_tra_office', {
        p_name: String(values.get('name') ?? '').trim(),
        p_region: String(values.get('region') ?? '').trim(),
        p_district: String(values.get('district') ?? '').trim() || null,
        p_reason: String(values.get('reason') ?? '').trim()
      })
      if (error) throw error
      await queryClient.invalidateQueries({ queryKey: ['admin-tra-offices'] })
      await queryClient.invalidateQueries({ queryKey: ['admin-provisioning-options'] })
    } catch (requestError) {
      setSettingError(getSupabaseError(requestError))
    } finally {
      setSettingBusy(false)
    }
  }

  const setTraOfficeActive = async (officeId: string, active: boolean) => {
    if (!supabase) return
    const reason = window.prompt(`Audit reason for ${active ? 'enabling' : 'disabling'} this TRA office:`)?.trim()
    if (!reason) return
    setSettingBusy(true)
    setSettingError(null)
    try {
      const { error } = await supabase.rpc('admin_set_tra_office_active', {
        p_office: officeId,
        p_active: active,
        p_reason: reason
      })
      if (error) throw error
      await queryClient.invalidateQueries({ queryKey: ['admin-tra-offices'] })
      await queryClient.invalidateQueries({ queryKey: ['admin-provisioning-options'] })
      await queryClient.invalidateQueries({ queryKey: ['admin-audit-logs'] })
    } catch (requestError) {
      setSettingError(getSupabaseError(requestError))
    } finally {
      setSettingBusy(false)
    }
  }

  const setJurisdictionActive = async (jurisdictionId: string, active: boolean) => {
    if (!supabase) return
    const reason = window.prompt(`Audit reason for ${active ? 'enabling' : 'disabling'} this jurisdiction:`)?.trim()
    if (!reason) return
    setSettingBusy(true)
    setSettingError(null)
    try {
      const { error } = await supabase.rpc('admin_set_jurisdiction_active', {
        p_jurisdiction: jurisdictionId,
        p_active: active,
        p_reason: reason
      })
      if (error) throw error
      await queryClient.invalidateQueries({ queryKey: ['admin-locations'] })
      await queryClient.invalidateQueries({ queryKey: ['admin-provisioning-options'] })
      await queryClient.invalidateQueries({ queryKey: ['admin-audit-logs'] })
    } catch (requestError) {
      setSettingError(getSupabaseError(requestError))
    } finally {
      setSettingBusy(false)
    }
  }

  const assignLodgeJurisdiction = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase) return
    const values = new FormData(event.currentTarget)
    setSettingBusy(true)
    setSettingError(null)
    try {
      const { error } = await supabase.rpc('admin_assign_lodge_jurisdiction', {
        p_lodge: String(values.get('lodge') ?? ''),
        p_jurisdiction: String(values.get('jurisdiction') ?? ''),
        p_reason: String(values.get('reason') ?? '').trim()
      })
      if (error) throw error
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-lodges'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-provisioning-options'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-audit-logs'] })
      ])
    } catch (requestError) {
      setSettingError(getSupabaseError(requestError))
    } finally {
      setSettingBusy(false)
    }
  }

  const decideApplication = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase || !selectedApplication || !applicationDecision || !applicationReason.trim() || !applicationConfirmed) return
    setSettingBusy(true)
    setSettingError(null)
    try {
      const { error } = await supabase.rpc('review_owner_application', {
        p_application_id: selectedApplication,
        p_decision: applicationDecision,
        p_reason: applicationReason.trim()
      })
      if (error) throw error
      setSelectedApplication(null)
      setApplicationDecision(null)
      setApplicationReason('')
      setApplicationConfirmed(false)
      await invalidateAdmin()
    } catch (requestError) {
      setSettingError(getSupabaseError(requestError))
    } finally {
      setSettingBusy(false)
    }
  }

  const reviewDocument = async (documentId: string, status: 'VERIFIED' | 'REJECTED') => {
    if (!supabase) return
    const reason = window.prompt(`Audit reason for ${status.toLowerCase()} decision:`)?.trim()
    if (!reason) return
    setSettingBusy(true)
    setSettingError(null)
    try {
      const { error } = await supabase.rpc('admin_review_business_document', {
        p_document_id: documentId,
        p_status: status,
        p_reason: reason
      })
      if (error) throw error
      await queryClient.invalidateQueries({ queryKey: ['admin-business-documents'] })
      await queryClient.invalidateQueries({ queryKey: ['admin-audit-logs'] })
    } catch (requestError) {
      setSettingError(getSupabaseError(requestError))
    } finally {
      setSettingBusy(false)
    }
  }

  const saveSetting = async (key: string, next: unknown, reason: string) => {
    if (!supabase) return
    setSettingBusy(true)
    setSettingError(null)
    try {
      const { error } = await supabase.rpc('update_application_setting', {
        p_key: key,
        p_value: next as Json,
        p_reason: reason
      })
      if (error) throw error
      await invalidateAdmin()
    } catch (requestError) {
      setSettingError(getSupabaseError(requestError))
    } finally {
      setSettingBusy(false)
    }
  }

  const updateFlag = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase) return
    const values = new FormData(event.currentTarget)
    const key = String(values.get('key') ?? '')
    const description = String(values.get('description') ?? '')
    const reason = String(values.get('reason') ?? '').trim()
    const enabled = values.get('enabled') === 'on'
    if (!reason) {
      setSettingError('Enter an audit reason for this feature flag change.')
      return
    }
    setSettingBusy(true)
    setSettingError(null)
    try {
      const { error } = await supabase.rpc('update_feature_flag', {
        p_key: key,
        p_enabled: enabled,
        p_description: description,
        p_reason: reason
      })
      if (error) throw error
      await invalidateAdmin()
    } catch (requestError) {
      setSettingError(getSupabaseError(requestError))
    } finally {
      setSettingBusy(false)
    }
  }

  const createAnnouncement = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase) return
    const form = event.currentTarget
    const values = new FormData(form)
    const titleValue = String(values.get('title') ?? '').trim()
    const body = String(values.get('body') ?? '').trim()
    const audience = String(values.get('audience') ?? 'ALL')
    const reason = String(values.get('reason') ?? '').trim()
    if (!reason) {
      setSettingError('Enter an audit reason for this announcement.')
      return
    }
    setAnnouncementBusy(true)
    setSettingError(null)
    try {
      const { error } = await supabase.rpc('create_platform_announcement', {
        p_title: titleValue,
        p_body: body,
        p_audience: audience,
        p_starts_at: new Date().toISOString(),
        p_ends_at: null,
        p_reason: reason
      })
      if (error) throw error
      form.reset()
      await invalidateAdmin()
      await queryClient.invalidateQueries({ queryKey: ['admin-announcements'] })
    } catch (requestError) {
      setSettingError(getSupabaseError(requestError))
    } finally {
      setAnnouncementBusy(false)
    }
  }

  if (!title) return <p className="form-error" role="alert">Unknown administrative module.</p>

  return <section className="admin-portal">
    <div className="section-heading"><div><p className="eyebrow">System administration</p><h2>{title}</h2></div></div>
    <ErrorMessage>{settingError}</ErrorMessage>

    {section === 'dashboard' && <AdminDashboard data={dashboardQuery.data} error={dashboardQuery.error ? getSupabaseError(dashboardQuery.error) : null} loading={dashboardQuery.isPending} />}

    {section === 'users' && <Panel title="Accounts">
      <div className="users-toolbar">
        <label className="search-box">
          <Search size={16} aria-hidden="true" />
          <span className="sr-only">Search by email</span>
          <input className="search-input" type="search" value={userSearch} onChange={(event) => { setUserSearch(event.target.value); setUserPage(0) }} placeholder="Search by email" />
        </label>
      </div>
      <details className="invite-panel"><summary>Invite a staff or government account</summary>
        <form onSubmit={(event) => void inviteUser(event)}>
          <div className="form-grid">
            <label>Email<input name="email" type="email" required maxLength={254} /></label>
            <label>Full name<input name="fullName" required minLength={2} maxLength={120} /></label>
            <label>Role<select name="role" value={inviteRole} onChange={(event) => {
              const value = event.currentTarget.value
              if (value === 'RECEPTIONIST' || value === 'COUNCIL_OFFICER' || value === 'TRA_OFFICER') setInviteRole(value)
            }}>
              <option value="RECEPTIONIST">Receptionist</option>
              <option value="COUNCIL_OFFICER">Council officer</option>
              <option value="TRA_OFFICER">TRA officer</option>
            </select></label>
            {inviteRole === 'RECEPTIONIST' && <label>Active lodge<select name="lodgeId" required defaultValue="">
              <option value="" disabled>Select lodge</option>
              {(provisioningOptionsQuery.data?.lodges ?? []).map((lodge) => <option key={lodge.id} value={lodge.id}>{lodge.name}</option>)}
            </select></label>}
            {inviteRole === 'COUNCIL_OFFICER' && <>
              <label>Verified institution<select name="institutionId" required defaultValue="">
                <option value="" disabled>Select institution</option>
                {(provisioningOptionsQuery.data?.institutions ?? []).filter((institution) =>
                  institution.active && institution.verified && ['COUNCIL', 'OTHER'].includes(institution.institution_type)
                ).map((institution) => <option key={institution.id} value={institution.id}>{institution.name}</option>)}
              </select></label>
              <label>Council jurisdiction<select name="jurisdictionId" required defaultValue="">
                <option value="" disabled>Select council</option>
                {(provisioningOptionsQuery.data?.jurisdictions ?? []).filter((jurisdiction) =>
                  jurisdiction.active && jurisdiction.level === 'COUNCIL'
                ).map((jurisdiction) => <option key={jurisdiction.id} value={jurisdiction.id}>{jurisdiction.name}</option>)}
              </select></label>
            </>}
            {inviteRole === 'TRA_OFFICER' && <>
              <label>Active TRA office<select name="officeId" required defaultValue="">
                <option value="" disabled>Select office</option>
                {(provisioningOptionsQuery.data?.offices ?? []).filter((office) => office.active)
                  .map((office) => <option key={office.id} value={office.id}>{office.name} · {office.region}</option>)}
              </select></label>
              <label>Region jurisdiction<select name="jurisdictionId" required defaultValue="">
                <option value="" disabled>Select region</option>
                {(provisioningOptionsQuery.data?.jurisdictions ?? []).filter((jurisdiction) =>
                  jurisdiction.active && jurisdiction.level === 'REGION'
                ).map((jurisdiction) => <option key={jurisdiction.id} value={jurisdiction.id}>{jurisdiction.name}</option>)}
              </select></label>
            </>}
            {inviteRole !== 'RECEPTIONIST' && <label>Employee number<input name="employeeNumber" required maxLength={80} /></label>}
            {inviteRole === 'RECEPTIONIST' && <label>Employee number (optional)<input name="employeeNumber" maxLength={80} /></label>}
            <label key={inviteRole}>Job title<input name="jobTitle" required minLength={1} maxLength={120} defaultValue={inviteRole === 'RECEPTIONIST' ? 'Receptionist' : ''} /></label>
            <label>Audit reason<textarea name="reason" required minLength={3} maxLength={500} /></label>
          </div>
          {provisioningOptionsQuery.error && <ErrorMessage>{getSupabaseError(provisioningOptionsQuery.error)}</ErrorMessage>}
          {invitationMessage && <p className="status active-status" role="status">{invitationMessage}</p>}
          <button className="primary" type="submit" disabled={settingBusy || provisioningOptionsQuery.isPending}>{settingBusy ? 'Sending…' : 'Send invitation'}</button>
        </form>
      </details>
      {profilesQuery.error && <ErrorMessage>{getSupabaseError(profilesQuery.error)}</ErrorMessage>}
      {profilesQuery.isPending ? <SkeletonTable columns={6} /> : (profilesQuery.data?.rows ?? []).length === 0
        ? <EmptyState title={userSearch.trim() ? 'No accounts match that email' : 'No accounts yet'} description={userSearch.trim() ? 'Check the spelling or clear the search.' : 'Accounts appear here once people are invited or join.'} />
        : <div className="table-wrap"><table>
          <thead><tr><th>Person</th><th>Role</th><th>Scope</th><th>Status</th><th>Created</th><th>Action</th></tr></thead>
          <tbody>
            {(profilesQuery.data?.rows ?? []).map((profile) => {
              const name = profile.full_name ?? profile.email ?? 'Unnamed account'
              const scope = [profile.region, profile.district, profile.council, profile.ward].filter(Boolean).join(' · ')
              return <tr key={profile.user_id}>
                <td><div className="person-cell">
                  <span className="avatar" aria-hidden="true">{initialsOf(profile.full_name, profile.email)}</span>
                  <div className="person-meta">
                    <b>{name}</b>
                    <small>{profile.email ?? 'No email on file'}{profile.email_verified === false ? ' · not verified' : ''}</small>
                  </div>
                </div></td>
                <td>{humanize(profile.role)}</td>
                <td>{scope || (profile.lodge_id ? <span title={profile.lodge_id}>Lodge {shortId(profile.lodge_id)}</span> : '—')}</td>
                <td><StatusPill value={profile.account_status} /></td>
                <td>{formatDate(profile.created_at)}</td>
                <td>{profile.role !== 'SYSTEM_ADMIN' && (profile.account_status === 'ACTIVE'
                  ? <button className="secondary" type="button" onClick={() => { setUserAction({ id: profile.user_id, name, status: 'SUSPENDED' }); setUserConfirmed(false) }}>Suspend</button>
                  : ['SUSPENDED', 'DISABLED'].includes(profile.account_status)
                    ? <button className="secondary" type="button" onClick={() => { setUserAction({ id: profile.user_id, name, status: 'ACTIVE' }); setUserConfirmed(false) }}>Restore</button>
                    : '—')}</td>
              </tr>
            })}
          </tbody>
        </table></div>}
      <div className="pager">
        <span>{(profilesQuery.data?.count ?? 0) === 0 ? 'No accounts' : `Showing ${userPage * 25 + 1}–${Math.min((userPage + 1) * 25, profilesQuery.data?.count ?? 0)} of ${profilesQuery.data?.count ?? 0}`}</span>
        <div>
          <button className="secondary" type="button" disabled={userPage === 0} onClick={() => setUserPage((page) => page - 1)}>Previous</button>
          <button className="secondary" type="button" disabled={(userPage + 1) * 25 >= (profilesQuery.data?.count ?? 0)} onClick={() => setUserPage((page) => page + 1)}>Next</button>
        </div>
      </div>
      {userAction && <Drawer
        eyebrow={userAction.name}
        title={userAction.status === 'SUSPENDED' ? 'Suspend account' : 'Restore account'}
        onClose={() => setUserAction(null)}
        footer={<>
          <button type="button" className="secondary" onClick={() => setUserAction(null)}>Cancel</button>
          <SubmitButton busy={settingBusy} form="user-status-form" disabled={!userConfirmed || userReason.trim().length < 3} className="primary" idle={userAction.status === 'SUSPENDED' ? 'Suspend account' : 'Restore account'} pending="Saving…" />
        </>}
      >
        <form id="user-status-form" className="form-stack" onSubmit={(event) => void changeUserStatus(event)} noValidate>
          <label>Reason for change<textarea value={userReason} onChange={(event) => setUserReason(event.target.value)} minLength={3} maxLength={500} required placeholder="e.g. Requested by the lodge owner" /></label>
          <label className="checkbox"><input type="checkbox" checked={userConfirmed} onChange={(event) => setUserConfirmed(event.target.checked)} /> I confirm this change.</label>
        </form>
      </Drawer>}
    </Panel>}

    {section === 'approvals' && <Panel title="Owner verification applications">
      {applicationsQuery.error && <ErrorMessage>{getSupabaseError(applicationsQuery.error)}</ErrorMessage>}
      {applicationsQuery.isPending ? <SkeletonTable columns={4} /> : (applicationsQuery.data ?? []).length === 0 ? <EmptyState title="No pending applications" /> : (applicationsQuery.data ?? []).map((application) => {
        const docs = (documentsQuery.data ?? []).filter((document) => document.application_id === application.id)
        const isSelected = selectedApplication === application.id
        return <article className="panel" key={application.id}>
          <h3>{application.lodge_name} · {application.status}</h3>
          <p>{application.owner_name} · {application.email} · {application.phone}</p>
          <p>{[application.region, application.district, application.council, application.ward, application.street].filter(Boolean).join(' · ')}</p>
          <p>TIN: {application.tin} · License: {application.license_no}</p>
          <p>Submitted: {formatDate(application.submitted_at)}{application.review_reason ? ` · Review: ${application.review_reason}` : ''}</p>
          <div className="table-wrap"><table><thead><tr><th>Document</th><th>Status</th><th>Access</th><th>Review</th></tr></thead><tbody>
            {docs.map((document) => <tr key={document.id}><td>{document.document_kind}</td><td>{document.verification_status}</td><td><button className="secondary" type="button" onClick={async () => {
              if (!supabase) return
              const { data, error } = await supabase.storage.from('owner-registration-documents').createSignedUrl(document.object_name, 60)
              if (error) setSettingError(getSupabaseError(error))
              else window.open(data.signedUrl, '_blank', 'noopener,noreferrer')
            }}>Open securely</button></td><td>{document.verification_status === 'PENDING' && <><button className="secondary" type="button" disabled={settingBusy} onClick={() => void reviewDocument(document.id, 'VERIFIED')}>Verify</button><button className="secondary" type="button" disabled={settingBusy} onClick={() => void reviewDocument(document.id, 'REJECTED')}>Reject</button></>}</td></tr>)}
          </tbody></table></div>
          <div className="panel-head"><button className="secondary" type="button" onClick={() => { setSelectedApplication(application.id); setApplicationDecision('APPROVE'); setApplicationConfirmed(false) }}>Approve</button><button className="secondary" type="button" onClick={() => { setSelectedApplication(application.id); setApplicationDecision('NEEDS_CORRECTION'); setApplicationConfirmed(false) }}>Request correction</button><button className="secondary" type="button" onClick={() => { setSelectedApplication(application.id); setApplicationDecision('REJECT'); setApplicationConfirmed(false) }}>Reject</button></div>
          {isSelected && <form onSubmit={(event) => void decideApplication(event)}>
            <label>Decision reason<textarea value={applicationReason} onChange={(event) => setApplicationReason(event.target.value)} minLength={3} maxLength={500} required /></label>
            <label className="checkbox"><input type="checkbox" checked={applicationConfirmed} onChange={(event) => setApplicationConfirmed(event.target.checked)} /> I reviewed the application and supporting documents; I confirm this {applicationDecision?.toLowerCase().replace('_', ' ')} decision.</label>
            <button className="primary" type="submit" disabled={settingBusy || !applicationConfirmed || applicationReason.trim().length < 3}>{settingBusy ? 'Saving…' : 'Confirm decision'}</button>
            <button className="secondary" type="button" onClick={() => setSelectedApplication(null)}>Cancel</button>
          </form>}
        </article>
      })}
    </Panel>}

    {section === 'lodges' && <DataTable title="Registered lodge directory" error={lodgesQuery.error ? getSupabaseError(lodgesQuery.error) : null} pending={lodgesQuery.isPending} columns={['Business', 'TIN', 'Jurisdiction', 'Status']} rows={(lodgesQuery.data ?? []).map((row) => [row.name, row.tin, [row.region, row.district, row.council, row.ward].join(' · '), row.status])} />}
    {section === 'government' && <>
      <Panel title="Government institutions">
        <form onSubmit={(event) => void createInstitution(event)}><div className="form-grid">
          <label>Institution name<input name="name" required minLength={2} maxLength={200} /></label>
          <label>Institution type<select name="type" defaultValue="COUNCIL"><option>REGIONAL</option><option>DISTRICT</option><option>COUNCIL</option><option>WARD</option><option>OTHER</option></select></label>
          <label>Audit reason<input name="reason" required minLength={3} maxLength={500} /></label>
        </div><button className="primary" type="submit" disabled={settingBusy}>Register institution for verification</button></form>
        <DataTable title="Institution verification status" error={institutionsQuery.error ? getSupabaseError(institutionsQuery.error) : null} pending={institutionsQuery.isPending} columns={['Institution', 'Type', 'Verified', 'Active', 'Action']} rows={(institutionsQuery.data ?? []).map((row) => [
          row.name, row.institution_type, String(row.verified), String(row.active),
          row.active
            ? <button className="secondary" type="button" disabled={settingBusy} onClick={() => void setInstitutionStatus(row.id, row.verified, false)}>Disable</button>
            : <button className="secondary" type="button" disabled={settingBusy} onClick={() => void setInstitutionStatus(row.id, true, true)}>Verify and enable</button>
        ])} />
      </Panel>
      <DataTable title="Government officer assignments" error={governmentQuery.error ? getSupabaseError(governmentQuery.error) : null} pending={governmentQuery.isPending} columns={['User ID', 'Institution ID', 'Jurisdiction ID', 'Employee number', 'Job title', 'Verified', 'Active']} rows={(governmentQuery.data ?? []).map((row) => [row.user_id, row.institution_id, row.jurisdiction_id, row.employee_number, row.job_title, formatDate(row.verified_at), String(row.active)])} />
    </>}
    {section === 'tra' && <>
      <Panel title="TRA offices">
        <form onSubmit={(event) => void createTraOffice(event)}><div className="form-grid">
          <label>Office name<input name="name" required minLength={2} maxLength={200} /></label>
          <label>Region<select name="region" required defaultValue=""><option value="" disabled>Select region</option>
            {(provisioningOptionsQuery.data?.jurisdictions ?? []).filter((row) => row.active && row.level === 'REGION')
              .map((row) => <option key={row.id} value={row.name}>{row.name}</option>)}
          </select></label>
          <label>District (optional)<input name="district" maxLength={120} /></label>
          <label>Audit reason<input name="reason" required minLength={3} maxLength={500} /></label>
        </div><button className="primary" type="submit" disabled={settingBusy || provisioningOptionsQuery.isPending}>Create inactive office</button></form>
        <DataTable title="TRA office directory" error={officesQuery.error ? getSupabaseError(officesQuery.error) : null} pending={officesQuery.isPending} columns={['Office', 'Region', 'District', 'Active', 'Action']} rows={(officesQuery.data ?? []).map((row) => [
          row.name, row.region, row.district ?? '—', String(row.active),
          <button className="secondary" type="button" disabled={settingBusy} onClick={() => void setTraOfficeActive(row.id, !row.active)}>{row.active ? 'Disable' : 'Enable'}</button>
        ])} />
      </Panel>
      <DataTable title="TRA officer assignments" error={traQuery.error ? getSupabaseError(traQuery.error) : null} pending={traQuery.isPending} columns={['User ID', 'Tax office ID', 'Jurisdiction ID', 'Employee number', 'Job title', 'Verified', 'Active']} rows={(traQuery.data ?? []).map((row) => [row.user_id, row.office_id, row.jurisdiction_id ?? '—', row.employee_number, row.job_title, formatDate(row.verified_at), String(row.active)])} />
    </>}
    {section === 'permissions' && <><DataTable title="Role permission matrix" error={permissionsQuery.error ? getSupabaseError(permissionsQuery.error) : null} pending={permissionsQuery.isPending} columns={['Permission', 'Description', 'Assigned role']} rows={(permissionsQuery.data?.permissions ?? []).flatMap((permission) => {
      const roles = (permissionsQuery.data?.roles ?? []).filter((assignment) => assignment.permission_key === permission.permission_key)
      return roles.length ? roles.map((assignment) => [permission.permission_key, permission.description, assignment.role]) : [[permission.permission_key, permission.description, '—']]
    })} /><DataTable title="Explicit user grants" error={permissionsQuery.error ? getSupabaseError(permissionsQuery.error) : null} pending={permissionsQuery.isPending} columns={['User ID', 'Permission', 'Granted by', 'Reason', 'Date']} rows={(permissionsQuery.data?.assigned ?? []).map((row) => [row.user_id, row.permission_key, row.granted_by, row.reason, formatDate(row.created_at)])} /></>}
    {section === 'locations' && <>
      <Panel title="Add a geographic jurisdiction">
        <form onSubmit={(event) => void createJurisdiction(event)}><div className="form-grid">
          <label>Level<select name="level" value={jurisdictionLevel} onChange={(event) => setJurisdictionLevel(event.target.value)}>
            <option value="REGION">Region</option><option value="DISTRICT">District</option>
            <option value="COUNCIL">Council</option><option value="WARD">Ward</option>
          </select></label>
          {jurisdictionLevel !== 'REGION' && <label>Parent jurisdiction<select name="parent" required defaultValue="">
            <option value="" disabled>Select parent</option>
            {(locationsQuery.data ?? []).filter((row) => row.active && row.level === ({
              DISTRICT: 'REGION', COUNCIL: 'DISTRICT', WARD: 'COUNCIL'
            }[jurisdictionLevel])).map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
          </select></label>}
          {jurisdictionLevel === 'REGION' && <input type="hidden" name="parent" value="" />}
          <label>Name<input name="name" required minLength={1} maxLength={120} /></label>
          <label>Code (optional)<input name="code" maxLength={120} /></label>
          <label>Audit reason<input name="reason" required minLength={3} maxLength={500} /></label>
        </div><button className="primary" type="submit" disabled={settingBusy || locationsQuery.isPending}>Create jurisdiction</button></form>
      </Panel>
      <Panel title="Map an existing lodge to an active ward">
        <p>Assignments are accepted only when the lodge's recorded region, district, council, and ward match the active hierarchy.</p>
        <form onSubmit={(event) => void assignLodgeJurisdiction(event)}><div className="form-grid">
          <label>Active lodge<select name="lodge" required defaultValue=""><option value="" disabled>Select lodge</option>
            {(provisioningOptionsQuery.data?.lodges ?? []).map((lodge) => <option key={lodge.id} value={lodge.id}>{lodge.name} · {lodge.ward}</option>)}
          </select></label>
          <label>Ward<select name="jurisdiction" required defaultValue=""><option value="" disabled>Select ward</option>
            {(provisioningOptionsQuery.data?.jurisdictions ?? []).filter((row) => row.active && row.level === 'WARD')
              .map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
          </select></label>
          <label>Audit reason<input name="reason" required minLength={3} maxLength={500} /></label>
        </div><button className="primary" type="submit" disabled={settingBusy || provisioningOptionsQuery.isPending}>Assign jurisdiction</button></form>
      </Panel>
      <DataTable title="Geographic jurisdiction hierarchy" error={locationsQuery.error ? getSupabaseError(locationsQuery.error) : null} pending={locationsQuery.isPending} columns={['Level', 'Name', 'Code', 'Parent ID', 'Active', 'Action']} rows={(locationsQuery.data ?? []).map((row) => [
        row.level, row.name, row.code ?? '—', row.parent_id ?? '—', String(row.active),
        <button className="secondary" type="button" disabled={settingBusy} onClick={() => void setJurisdictionActive(row.id, !row.active)}>{row.active ? 'Disable' : 'Enable'}</button>
      ])} />
    </>}

    {(section === 'settings' || section === 'app-management') && <>
      <Panel title="Application settings">
        {settingError && <ErrorMessage>{settingError}</ErrorMessage>}
        {settingsQuery.error && <ErrorMessage>{getSupabaseError(settingsQuery.error)}</ErrorMessage>}
        {settingsQuery.isPending ? <SkeletonTable columns={3} /> : <div className="table-wrap"><table><thead><tr><th>Setting</th><th>Current</th><th>Change</th></tr></thead><tbody>
          {(settingsQuery.data?.settings ?? []).map((setting) => <tr key={setting.setting_key}>
            <td><b>{humanize(setting.setting_key)}</b><small><code>{setting.setting_key}</code></small></td>
            <td>{settingKind(setting.setting_value) === 'boolean' ? <StatusPill value={Boolean(setting.setting_value)} /> : formatSettingValue(setting.setting_value)}</td>
            <td><SettingEditor settingKey={setting.setting_key} value={setting.setting_value} busy={settingBusy} onSave={saveSetting} /></td>
          </tr>)}
        </tbody></table></div>}
      </Panel>
      {section === 'app-management' && <Panel title="Feature flags">
        <div className="table-wrap"><table><thead><tr><th>Feature</th><th>Description</th><th>Enabled</th><th>Audit reason</th><th></th></tr></thead><tbody>
          {(settingsQuery.data?.flags ?? []).map((flag) => <tr key={flag.flag_key}><td><b>{humanize(flag.flag_key)}</b><small><code>{flag.flag_key}</code></small></td><td>{flag.description}</td><td><form onSubmit={(event) => void updateFlag(event)}><input type="hidden" name="key" value={flag.flag_key} /><input type="hidden" name="description" value={flag.description} /><label className="checkbox"><input name="enabled" type="checkbox" defaultChecked={flag.enabled} />Enabled</label><label>Reason<input name="reason" required minLength={3} /></label><button className="secondary" type="submit" disabled={settingBusy}>Update</button></form></td><td>{formatDate(flag.updated_at)}</td><td></td></tr>)}
        </tbody></table></div>
      </Panel>}
    </>}

    {section === 'integrations' && <DataTable title="Recorded integration events" error={integrationsQuery.error ? getSupabaseError(integrationsQuery.error) : null} pending={integrationsQuery.isPending} columns={['Provider', 'Status', 'Lodge ID', 'Recorded']} rows={(integrationsQuery.data ?? []).map((row) => [row.provider, row.status, row.lodge_id, formatDate(row.created_at)])} />}
    {section === 'notifications' && <>
      <Panel title="Publish platform announcement">
        <form className="form-grid" onSubmit={(event) => void createAnnouncement(event)}>
          <label>Title<input name="title" required maxLength={200} /></label>
          <label>Audience<select name="audience"><option value="ALL">All users</option><option value="LODGE_OWNER">Lodge owners</option><option value="RECEPTIONIST">Receptionists</option><option value="COUNCIL_OFFICER">Council officers</option><option value="TRA_OFFICER">TRA officers</option></select></label>
          <label className="wide-field">Message<textarea name="body" required maxLength={5000} /></label>
          <label>Audit reason<input name="reason" required minLength={3} /></label>
          <button className="primary" type="submit" disabled={announcementBusy}>{announcementBusy ? 'Publishing…' : 'Publish announcement'}</button>
        </form>
      </Panel>
      <DataTable title="Published announcements" error={announcementsQuery.error ? getSupabaseError(announcementsQuery.error) : null} pending={announcementsQuery.isPending} columns={['Title', 'Audience', 'Active', 'Starts', 'Ends']} rows={(announcementsQuery.data ?? []).map((row) => [row.title, row.audience, String(row.active), formatDate(row.starts_at), formatDate(row.ends_at)])} />
    </>}
    {section === 'audit-logs' && <DataTable title="Immutable administrative activity" error={auditQuery.error ? getSupabaseError(auditQuery.error) : null} pending={auditQuery.isPending} columns={['Time', 'Actor', 'Action', 'Target', 'Reason']} rows={(auditQuery.data ?? []).map((row) => [formatDate(row.created_at), <span title={row.actor_id}>{shortId(row.actor_id)}</span>, humanize(row.action), targetLabel(row.target_type, row.target_id), row.reason])} />}
    {section === 'system-health' && <>
      <div className="kpi-grid">
        <Kpi label="Database health" value={dashboardQuery.data?.database_health ?? 'Unknown'} />
        <Kpi label="Edge Function health" value={dashboardQuery.data?.edge_function_health.length ? 'Reported' : 'Unknown — no recent heartbeat'} />
        <Kpi label="Latest health events" value={String(healthQuery.data?.length ?? 0)} />
      </div>
      <DataTable title="Health telemetry" error={healthQuery.error ? getSupabaseError(healthQuery.error) : dashboardQuery.error ? getSupabaseError(dashboardQuery.error) : null} pending={healthQuery.isPending || dashboardQuery.isPending} columns={['Time', 'Component', 'Name', 'Status', 'Details']} rows={(healthQuery.data ?? []).map((row) => [formatDate(row.checked_at), row.component, row.component_name, row.status, JSON.stringify(row.details)])} />
    </>}
  </section>
}

function AdminDashboard({ data, error, loading }: { data?: AdminDashboard; error: string | null; loading: boolean }) {
  if (loading) return <SkeletonKpiRow count={12} />
  if (error) return <ErrorMessage>{error}</ErrorMessage>
  if (!data) return <ErrorMessage>Administrative dashboard returned no metrics.</ErrorMessage>
  return <>
    <div className="kpi-grid">
      <Kpi label="Total registered lodges" value={String(data.total_lodges)} />
      <Kpi label="Active lodges" value={String(data.active_lodges)} />
      <Kpi label="Pending owner applications" value={String(data.pending_owner_applications)} />
      <Kpi label="Total users" value={String(data.total_users)} />
      <Kpi label="Active users" value={String(data.active_users)} />
      <Kpi label="Suspended accounts" value={String(data.suspended_accounts)} />
      <Kpi label="Government accounts" value={String(data.government_accounts)} />
      <Kpi label="TRA accounts" value={String(data.tra_accounts)} />
      <Kpi label="Lodge owners" value={String(data.lodge_owners)} />
      <Kpi label="Receptionists" value={String(data.receptionists)} />
      <Kpi label="Database" value={humanize(data.database_health)} delta={data.database_health === 'ok' ? 'Healthy' : 'Needs attention'} tone={data.database_health === 'ok' ? 'positive' : 'warning'} />
      <Kpi label="Edge functions" value={data.edge_function_health.length ? 'Reporting' : 'Not reporting'} delta={data.edge_function_health.length ? 'Live' : 'Unknown'} tone={data.edge_function_health.length ? 'positive' : 'warning'} note={data.edge_function_health.length ? undefined : 'No recent heartbeat yet. Unknown is not the same as unhealthy.'} />
    </div>
    <Panel title="Integration status">
      {data.integration_status.length ? <div className="table-wrap"><table><thead><tr><th>Provider</th><th>Status</th></tr></thead><tbody>{data.integration_status.map((item) => <tr key={item.provider}><td>{item.provider}</td><td>{item.status}</td></tr>)}</tbody></table></div> : <p>No integration status records are available.</p>}
    </Panel>
    <DataTable title="Recent administrative activity" error={null} pending={false} columns={['Time', 'Actor', 'Action', 'Target']} rows={data.recent_activity.map((item) => [formatDate(item.created_at), <span title={item.actor_id}>{shortId(item.actor_id)}</span>, humanize(item.action), targetLabel(item.target_type, item.target_id)])} />
  </>
}

function DataTable({ title, error, pending, columns, rows }: {
  title: string
  error: string | null
  pending: boolean
  columns: string[]
  rows: React.ReactNode[][]
}) {
  return <Panel title={title}>
    <ErrorMessage>{error}</ErrorMessage>
    {pending ? <SkeletonTable columns={columns.length} /> : <div className="table-wrap"><table><thead><tr>{columns.map((column) => <th key={column}>{column}</th>)}</tr></thead><tbody>
      {rows.length ? rows.map((row, index) => <tr key={`${title}-${index}`}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>) : <tr><td colSpan={columns.length}><EmptyState title="Nothing here yet" description="Records will appear here once they exist." /></td></tr>}
    </tbody></table></div>}
  </Panel>
}

