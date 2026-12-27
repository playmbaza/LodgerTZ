import { JurisdictionFields } from '../components/JurisdictionFields'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getSupabaseError, fetchAuthProfile, supabase } from '../lib/supabase'
import { useAppStore } from '../stores/appStore'
import { AuthLayout } from '../components/AuthLayout'
import { PasswordField, SubmitButton, TextField, SelectField } from '../components/FormField'
import { normalizeGuestPhone } from '../lib/companion'
import { EmptyState } from '../components/EmptyState'
import { StatusPill } from '../components/StatusPill'
import { SkeletonCard, SkeletonTable } from '../components/Skeleton'

const passwordPattern = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/

export function SetPasswordPage() {
  const navigate = useNavigate()
  const setAuthenticatedProfile = useAppStore((state) => state.setAuthenticatedProfile)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ready, setReady] = useState<boolean | null>(null)
  const [fieldErrors, setFieldErrors] = useState<{ password?: string; confirmation?: string }>({})

  useEffect(() => {
    let active = true
    if (!supabase) {
      setReady(false)
      return () => { active = false }
    }
    void supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return
      if (sessionError) {
        setError(getSupabaseError(sessionError))
        setReady(false)
        return
      }
      setReady(Boolean(data.session))
    }).catch((sessionError: unknown) => {
      if (!active) return
      setError(getSupabaseError(sessionError))
      setReady(false)
    })
    return () => { active = false }
  }, [])

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase) {
      setError('Supabase authentication is not configured.')
      return
    }
    const values = new FormData(event.currentTarget)
    const password = String(values.get('password') ?? '')
    const confirmation = String(values.get('confirmation') ?? '')
    const nextErrors = {
      password: passwordPattern.test(password) ? undefined : 'Use at least 8 characters with uppercase, lowercase, and a number.',
      confirmation: password === confirmation ? undefined : 'The passwords do not match.'
    }
    setFieldErrors(nextErrors)
    if (nextErrors.password || nextErrors.confirmation) return
    setBusy(true)
    setError(null)
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password })
      if (updateError) throw updateError
      const { data: userData, error: userError } = await supabase.auth.getUser()
      if (userError) throw userError
      if (!userData.user) throw new Error('The invitation session has expired. Request a new invitation.')
      const profile = await fetchAuthProfile(userData.user.id)
      setAuthenticatedProfile(profile)
      navigate(profile.role === 'LODGE_OWNER' ? (profile.lodgeId ? '/owner/dashboard' : '/owner/onboarding') : '/reception/dashboard', { replace: true })
    } catch (requestError) {
      setError(getSupabaseError(requestError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout
      title="Set your password"
    >
      {ready === null && <p className="auth-description" role="status">Checking your invitation…</p>}
      {ready === false && <p className="form-error" role="alert">Open this page from a valid LodgeLedger invitation link.</p>}
      {ready === true && (
        <form className="auth-form" onSubmit={(event) => void submit(event)} noValidate>
          <PasswordField
            name="password"
            label="New password"
            autoComplete="new-password"
            hint="At least 8 characters, with uppercase, lowercase, and a number."
            onBlur={(event) => setFieldErrors((prev) => ({ ...prev, password: passwordPattern.test(event.target.value) ? undefined : 'Use at least 8 characters with uppercase, lowercase, and a number.' }))}
            error={fieldErrors.password}
          />
          <PasswordField
            name="confirmation"
            label="Confirm password"
            autoComplete="new-password"
            onBlur={(event) => {
              const passwordInput = event.currentTarget.form?.elements.namedItem('password') as HTMLInputElement | null
              const matches = passwordInput?.value === event.target.value
              setFieldErrors((prev) => ({ ...prev, confirmation: matches ? undefined : 'The passwords do not match.' }))
            }}
            error={fieldErrors.confirmation}
          />
          {error && <p className="form-error" role="alert">{error}</p>}
          <SubmitButton busy={busy} idle="Set password" pending="Saving…" />
        </form>
      )}
      {error && ready !== true && <p className="form-error" role="alert">{error}</p>}
    </AuthLayout>
  )
}

export function OwnerSignupPage() {
  const navigate = useNavigate()
  const setProfile = useAppStore(state => state.setAuthenticatedProfile)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const register = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase || busy) return
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email') ?? '').trim().toLowerCase()
    const password = String(form.get('password') ?? '')
    if (password.length < 12 || new TextEncoder().encode(password).length > 72) { setError('Choose a password of at least 12 characters (up to 72 bytes).'); return }
    if (password !== form.get('confirm')) { setError('The passwords do not match.'); return }
    setBusy(true); setError('')
    try {
      const { data: created, error: signupError } = await supabase.functions.invoke<{ ok: boolean }>('register-owner', { body: { email, password } })
      if (signupError) {
        const response = 'context' in signupError ? signupError.context : undefined
        const body = response instanceof Response ? await response.json().catch(() => null) : null
        throw new Error(typeof body?.error === 'string' ? body.error : 'Could not create the account. Please try again.')
      }
      if (!created?.ok) throw new Error('Could not create the account. Please try again.')
      const { data, error: loginError } = await supabase.auth.signInWithPassword({ email, password })
      if (loginError || !data.session || !data.user) {
        throw new Error('Your account was created. Sign in with the email and password you just entered.')
      }
      setProfile(await fetchAuthProfile(data.user.id))
      navigate('/owner/onboarding', { replace: true })
    } catch (e) { setError(getSupabaseError(e)) }
    finally { setBusy(false) }
  }
  return <AuthLayout title="Create owner account" footer={<Link to="/login">Already registered? Sign in</Link>}>
    <form className="auth-form" onSubmit={register}>
      <TextField label="Email address" name="email" type="email" required autoComplete="email" />
      <PasswordField label="Password" name="password" minLength={12} required autoComplete="new-password" hint="At least 12 characters." />
      <PasswordField label="Confirm password" name="confirm" minLength={12} required autoComplete="new-password" />
      {error && <p className="form-error" role="alert">{error}</p>}
      {!supabase && <p className="form-error">Authentication is not configured.</p>}
      <SubmitButton busy={busy} disabled={!supabase} idle="Create owner account" pending="Creating…" />
    </form>
  </AuthLayout>
}

export function OwnerOnboardingPage() {
  const navigate = useNavigate()
  const setProfile = useAppStore(state => state.setAuthenticatedProfile)
  const logout = useAppStore(state => state.logout)
  const queryClient = useQueryClient()
  const [location, setLocation] = useState({ region: '', district: '', council: '', ward: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase || busy || !location.ward) return
    const form = new FormData(event.currentTarget)
    setBusy(true); setError('')
    try {
      const { error } = await supabase.rpc('owner_setup_lodge', {
        p_name: String(form.get('lodgeName') ?? '').trim(), p_owner_name: String(form.get('ownerName') ?? '').trim(),
        p_phone: String(form.get('phone') ?? '').trim(), p_ward: location.ward,
        p_street: String(form.get('street') ?? '').trim() || null
      })
      if (error) throw error
      const { data, error: authError } = await supabase.auth.getUser()
      if (authError || !data.user) throw new Error('Please sign in again.')
      setProfile(await fetchAuthProfile(data.user.id))
      queryClient.clear()
      navigate('/owner/dashboard', { replace: true })
    } catch (e) { setError(getSupabaseError(e)) }
    finally { setBusy(false) }
  }
  const signOut = async () => { if (supabase) await supabase.auth.signOut(); queryClient.clear(); logout(); navigate('/login') }
  return <AuthLayout title="Set up your lodge" footer={<button className="link-button" onClick={() => void signOut()}>Sign out</button>}>
    <form className="auth-form" onSubmit={submit}>
      <TextField label="Lodge name" name="lodgeName" required minLength={2} maxLength={200} />
      <TextField label="Owner name" name="ownerName" required minLength={2} maxLength={120} />
      <TextField label="Contact phone" name="phone" type="tel" required minLength={5} maxLength={32} placeholder="+255…" />
      <JurisdictionFields value={location} onChange={setLocation} />
      <TextField label="Street / address (optional)" name="street" maxLength={200} />
      {error && <p className="form-error" role="alert">{error}</p>}
      <SubmitButton busy={busy} disabled={!supabase || !location.ward} idle="Open my lodge" pending="Setting up…" />
    </form>
  </AuthLayout>
}

export function OwnerStaffPage() {
  const activeLodgeId = useAppStore((state) => state.lodgeId)
  const queryClient = useQueryClient()
  const requestId = useRef(crypto.randomUUID())
  const [chosenLodge, setChosenLodge] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [createdLogin, setCreatedLogin] = useState<string | null>(null)
  const [staffReason, setStaffReason] = useState('')

  const lodgesQuery = useQuery({
    queryKey: ['owner-lodges'],
    enabled: Boolean(supabase),
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error: requestError } = await supabase.from('lodges').select('id,name,ward').order('name')
      if (requestError) throw requestError
      return data
    }
  })
  const lodges = useMemo(() => lodgesQuery.data ?? [], [lodgesQuery.data])
  const selectedLodgeId = chosenLodge ?? (activeLodgeId || lodges[0]?.id) ?? null
  const selectedLodge = lodges.find((lodge) => lodge.id === selectedLodgeId) ?? null

  const staffQuery = useQuery({
    queryKey: ['owner-staff', selectedLodgeId],
    enabled: Boolean(supabase && selectedLodgeId),
    queryFn: async () => {
      if (!supabase || !selectedLodgeId) throw new Error('Choose a lodge first.')
      const { data, error: requestError } = await supabase.rpc('owner_staff_directory_v2', { p_lodge: selectedLodgeId })
      if (requestError) throw requestError
      return data
    }
  })

  const createAccess = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    if (!supabase || !selectedLodge) {
      setError('Choose a lodge first.')
      return
    }
    const form = event.currentTarget
    const values = new FormData(form)
    setBusy(true)
    setError(null)
    setMessage(null)
    setCreatedLogin(null)
    try {
      const phone = normalizeGuestPhone(String(values.get('phone') ?? ''))
      if (!/^\+[1-9]\d{6,14}$/.test(phone)) throw new Error('Enter a valid mobile number with country code.')
      const body = {
        password: String(values.get('password') ?? ''),
        fullName: String(values.get('fullName') ?? '').trim(),
        lodgeId: selectedLodge.id,
        jobTitle: String(values.get('jobTitle') ?? '').trim(),
        employeeNumber: String(values.get('employeeNumber') ?? '').trim(),
        phone,
        idType: String(values.get('idType') ?? ''),
        idNumber: String(values.get('idNumber') ?? '').trim(),
        idempotencyKey: requestId.current
      }
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
      if (sessionError || !sessionData.session?.access_token) throw new Error('Your session has expired. Sign in again.')
      const invoke = (accessToken: string) => supabase!.functions.invoke<{login: string}>('create-receptionist', {
        body, headers: { Authorization: 'Bearer ' + accessToken }
      })
      let result = await invoke(sessionData.session.access_token)
      if (result.error && (result.error as { context?: Response }).context?.status === 401) {
        // Retry only an authentication failure, using the SAME idempotency key.
        const { data: refreshed, error: refreshError } = await supabase.auth.refreshSession()
        if (refreshError || !refreshed.session?.access_token) throw new Error('Your session has expired. Sign in again.')
        result = await invoke(refreshed.session.access_token)
      }
      const { data, error: createError } = result
      if (createError) {
        const response = (createError as { context?: Response }).context
        const result = await response?.json().catch(() => null)
        throw new Error(typeof result?.error === 'string' ? result.error : getSupabaseError(createError))
      }
      if (typeof data?.login !== 'string') throw new Error('Account setup did not return a sign-in ID. Retry with the same details.')
      requestId.current = crypto.randomUUID()
      form.reset()
      setCreatedLogin(data.login)
      await queryClient.invalidateQueries({ queryKey: ['owner-staff', selectedLodgeId] })
    } catch (requestError) {
      setError(getSupabaseError(requestError))
    } finally {
      setBusy(false)
    }
  }

  const setAccess = async (userId: string, active: boolean) => {
    if (!supabase || !selectedLodgeId) return
    if (staffReason.trim().length < 3) {
      setError('Add a short reason before changing access.')
      return
    }
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      const { error: requestError } = await supabase.rpc('owner_set_staff_access', {
        p_lodge: selectedLodgeId,
        p_user: userId,
        p_active: active,
        p_reason: staffReason.trim()
      })
      if (requestError) throw requestError
      setStaffReason('')
      setMessage(active ? 'Access restored.' : 'Access suspended.')
      await queryClient.invalidateQueries({ queryKey: ['owner-staff', selectedLodgeId] })
    } catch (requestError) {
      setError(getSupabaseError(requestError))
    } finally {
      setBusy(false)
    }
  }

  if (lodgesQuery.error) return <p className="form-error" role="alert">{getSupabaseError(lodgesQuery.error)}</p>
  if (lodgesQuery.isPending) return <SkeletonCard lines={4} />
  if (lodges.length === 0) {
    return <EmptyState title="No lodges yet" description="Set up your lodge before creating reception accounts." />
  }

  return <>
    {lodges.length > 1 && <label className="lodge-picker">Lodge
      <select value={selectedLodgeId ?? ''} onChange={(event) => setChosenLodge(event.target.value)}>
        {lodges.map((lodge) => <option key={lodge.id} value={lodge.id}>{lodge.name}{lodge.ward ? ` · ${lodge.ward}` : ''}</option>)}
      </select>
    </label>}

    {error && <p className="form-error" role="alert">{error}</p>}
    {message && <p className="form-success" role="status">{message}</p>}

    {createdLogin && <div className="panel" role="status">
      <p>Receptionist login ID:</p>
      <p><strong>{createdLogin}</strong></p>
      <p>Share the login ID and password privately.</p>
    </div>}

    <section className="panel">
      <h2 className="panel-title">Create receptionist access{selectedLodge ? ` for ${selectedLodge.name}` : ''}</h2>
      <form className="form-stack" onSubmit={(event) => void createAccess(event)}>
        <div className="form-grid">
          <TextField name="fullName" label="Full name" required minLength={2} maxLength={120} autoComplete="off" />
          <TextField name="phone" label="Mobile number" type="tel" required maxLength={25} placeholder="+255…" autoComplete="off" />
          <SelectField name="idType" label="ID type" options={['NIDA', 'Passport', 'Voter ID', 'Driving License']} defaultValue="NIDA" required />
          <TextField name="idNumber" label="ID number" required minLength={2} maxLength={100} autoComplete="off" />
          <PasswordField name="password" label="Initial password" required minLength={12} maxLength={72}
            autoComplete="new-password" hint="Use at least 12 characters. If you retry after an error, use the same password." />
          <TextField name="jobTitle" label="Job title" defaultValue="Receptionist" required maxLength={120} />
          <TextField name="employeeNumber" label="Employee number (optional)" maxLength={80} />
        </div>
        <div><SubmitButton busy={busy} disabled={!selectedLodge} className="primary" idle="Create access" pending="Creating…" /></div>
      </form>
    </section>

    <section className="panel">
      <h2 className="panel-title">Receptionists{selectedLodge ? ` at ${selectedLodge.name}` : ''}</h2>
      <div className="users-toolbar">
        <TextField label="Reason for access changes" value={staffReason} onChange={(event) => setStaffReason(event.target.value)} placeholder="e.g. Left the lodge" />
      </div>
      {staffQuery.error && <p className="form-error" role="alert">{getSupabaseError(staffQuery.error)}</p>}
      {staffQuery.isPending
        ? <SkeletonTable columns={4} />
        : (staffQuery.data ?? []).length === 0
          ? <EmptyState title="No receptionists yet" />
          : <div className="table-wrap"><table>
            <thead><tr><th>Person</th><th>Job title</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {(staffQuery.data ?? []).map((staff) => <tr key={staff.id}>
                <td><b>{staff.full_name || 'Receptionist'}</b><small>{staff.email}</small>{staff.phone&&<small>{staff.phone}</small>}{staff.id_type&&<small>{staff.id_type} {staff.id_reference}</small>}</td>
                <td>{staff.job_title}</td>
                <td><StatusPill value={staff.active ? 'ACTIVE' : 'SUSPENDED'} /></td>
                <td><button className="secondary" type="button" disabled={busy} onClick={() => void setAccess(staff.user_id, !staff.active)}>{staff.active ? 'Suspend' : 'Restore'}</button></td>
              </tr>)}
            </tbody>
          </table></div>}
    </section>
  </>
}
