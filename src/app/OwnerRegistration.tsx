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
import { SkeletonCard } from '../components/Skeleton'
import { ArrowLeftRight, Check, CheckCircle2, Copy, KeyRound, Mail, Pencil, Plus, Trash2 } from 'lucide-react'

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

export function OwnerLodgesPage() {
  const lodgeId=useAppStore(state=>state.lodgeId)
  const setProfile=useAppStore(state=>state.setAuthenticatedProfile)
  const client=useQueryClient()
  const [adding,setAdding]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [location,setLocation]=useState({region:'',district:'',council:'',ward:''})
  const requestId=useRef(crypto.randomUUID())
  const lodges=useQuery({queryKey:['owner-lodges'],enabled:Boolean(supabase),queryFn:async()=>{
    const {data,error}=await supabase!.from('lodges').select('id,name,ward').order('name')
    if(error)throw error
    return data
  }})
  const identity=useQuery({queryKey:['portal-login-id','LODGE_OWNER'],enabled:Boolean(supabase),queryFn:async()=>{
    const {data,error}=await supabase!.rpc('my_portal_login_id',{});if(error)throw error;return data
  }})
  async function select(id:string){
    const {error}=await supabase!.rpc('owner_select_lodge',{p_lodge:id})
    if(error)throw error
    const {data}=await supabase!.auth.getUser()
    if(!data.user)throw new Error('Sign in again.')
    setProfile(await fetchAuthProfile(data.user.id))
    await client.invalidateQueries()
  }
  async function open(id:string){
    if(!supabase||busy)return
    setBusy(true);setError('')
    try{await select(id)}catch(e){setError(getSupabaseError(e))}finally{setBusy(false)}
  }
  async function create(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault()
    if(!supabase||busy||!location.ward)return
    const form=new FormData(event.currentTarget)
    const field=(name:string)=>String(form.get(name)??'').trim()
    setBusy(true);setError('')
    try{
      const {data,error}=await supabase.rpc('owner_create_lodge',{p_name:field('name'),p_owner_name:field('owner'),p_phone:field('phone'),p_ward:location.ward,p_street:field('street')||null,p_request:requestId.current})
      if(error||!data)throw error??new Error('Lodge creation was not confirmed.')
      await select(data)
      setAdding(false);requestId.current=crypto.randomUUID()
      setLocation({region:'',district:'',council:'',ward:''})
    }catch(e){setError(getSupabaseError(e))}finally{setBusy(false)}
  }
  return <div className="receptionists-page">
    <section className="panel form-stack">
      <div className="section-heading"><h2>My lodges</h2><button className="primary" type="button" disabled={busy} onClick={()=>setAdding(value=>!value)}><Plus size={17}/>{adding?'Cancel':'Add lodge'}</button></div>
      {typeof identity.data==='string'&&identity.data&&<ReceptionistLogin login={identity.data}/>}
      {error&&<p className="form-error" role="alert">{error}</p>}
      {lodges.isPending?<SkeletonCard lines={3}/>:lodges.error?<p className="form-error">{getSupabaseError(lodges.error)}</p>:<div className="owner-lodge-list">
        {(lodges.data??[]).map(l=><div className="owner-lodge-item" key={l.id}><div><strong>{l.name}</strong><p className="muted-text">{l.ward}</p></div>{l.id===lodgeId?<StatusPill value="ACTIVE"/>:<button className="secondary" disabled={busy} onClick={()=>void open(l.id)}>Open lodge</button>}</div>)}
      </div>}
    </section>
    {adding&&<section className="panel"><h2 className="panel-title">Add another lodge</h2><form className="form-stack" onSubmit={event=>void create(event)}>
      <TextField label="Lodge name" name="name" required minLength={2} maxLength={200}/>
      <TextField label="Owner name" name="owner" required minLength={2} maxLength={120}/>
      <TextField label="Contact phone" name="phone" required type="tel" minLength={5} maxLength={32}/>
      <JurisdictionFields value={location} onChange={setLocation}/>
      <TextField label="Street / address (optional)" name="street" maxLength={200}/>
      <SubmitButton busy={busy} disabled={!location.ward} idle="Create lodge" pending="Creating…"/>
    </form></section>}
  </div>
}

function ReceptionistLogin({ login }: { login: string }) {
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'failed'>('idle')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(login)
      setCopyStatus('copied')
    } catch {
      setCopyStatus('failed')
    }
  }
  return <div className="staff-login">
    <span className="staff-login-label">Login ID</span>
    <code className="staff-login-value">{login}</code>
    <button className="secondary staff-copy" type="button" onClick={() => void copy()}>
      {copyStatus === 'copied' ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
      {copyStatus === 'copied' ? 'Copied' : 'Copy login ID'}
    </button>
    <span className={copyStatus === 'failed' ? 'field-error' : 'sr-only'} role="status">
      {copyStatus === 'copied' ? 'Login ID copied.' : copyStatus === 'failed' ? 'Select the login ID to copy it manually.' : ''}
    </span>
  </div>
}

export function OwnerStaffPage() {
  const activeLodgeId = useAppStore((state) => state.lodgeId)
  const queryClient = useQueryClient()
  const requestId = useRef(crypto.randomUUID())
  const [chosenLodge, setChosenLodge] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [createdAccount, setCreatedAccount] = useState<{ login: string; name: string; lodgeId: string } | null>(null)
  const successHeading = useRef<HTMLHeadingElement>(null)
  const [staffReason, setStaffReason] = useState('')
  const [staffAction, setStaffAction] = useState<{ userId: string; mode: 'edit' | 'password' | 'delete' | 'transfer' | 'email' } | null>(null)
  const [staffError, setStaffError] = useState<string | null>(null)
  const [staffMessage, setStaffMessage] = useState<string | null>(null)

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
      const { data, error: requestError } = await supabase.rpc('owner_staff_directory_v5', { p_lodge: selectedLodgeId })
      if (requestError) throw requestError
      return data
    }
  })

  const visibleCreated = createdAccount?.lodgeId === selectedLodgeId ? createdAccount : null
  const createdStaff = (staffQuery.data ?? []).find((staff) => staff.login_id === visibleCreated?.login)
  useEffect(() => {
    if (visibleCreated) successHeading.current?.focus()
  }, [visibleCreated])

  // Supabase Auth credentials are only changed by the authenticated server handler.
  const invokeStaff = async <T,>(body: Record<string, unknown>): Promise<T> => {
    if (!supabase) throw new Error('Supabase is not configured.')
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
    if (sessionError || !sessionData.session?.access_token) throw new Error('Your session has expired. Sign in again.')
    const invoke = (accessToken: string) => supabase!.functions.invoke<T>('create-receptionist', {
      body, headers: { Authorization: 'Bearer ' + accessToken }
    })
    let result = await invoke(sessionData.session.access_token)
    if (result.error && (result.error as { context?: Response }).context?.status === 401) {
      const { data: refreshed, error: refreshError } = await supabase.auth.refreshSession()
      if (refreshError || !refreshed.session?.access_token) throw new Error('Your session has expired. Sign in again.')
      result = await invoke(refreshed.session.access_token)
    }
    if (result.error) {
      const response = (result.error as { context?: Response }).context
      const details = await response?.json().catch(() => null)
      throw new Error(typeof details?.error === 'string' ? details.error : getSupabaseError(result.error))
    }
    if (!result.data) throw new Error('The server did not confirm the operation.')
    return result.data
  }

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
    setCreatedAccount(null)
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
      const data = await invokeStaff<{loginId: string}>(body)
      if (typeof data?.loginId !== 'string') throw new Error('Account setup did not return a sign-in ID. Retry with the same details.')
      requestId.current = crypto.randomUUID()
      form.reset()
      setCreatedAccount({ login: data.loginId, name: body.fullName, lodgeId: selectedLodge.id })
      await queryClient.invalidateQueries({ queryKey: ['owner-staff', selectedLodgeId] })
    } catch (requestError) {
      setError(getSupabaseError(requestError))
    } finally {
      setBusy(false)
    }
  }

  const setAccess = async (userId: string, active: boolean) => {
    if (!supabase || !selectedLodgeId || busy) return
    if (staffReason.trim().length < 3) {
      setStaffError('Add a short reason before changing access.')
      return
    }
    setBusy(true)
    setStaffError(null)
    setStaffMessage(null)
    try {
      const { error: requestError } = await supabase.rpc('owner_set_staff_access', {
        p_lodge: selectedLodgeId, p_user: userId, p_active: active, p_reason: staffReason.trim()
      })
      if (requestError) throw requestError
      setStaffReason('')
      setStaffMessage(active ? 'Access restored.' : 'Access suspended.')
      await queryClient.invalidateQueries({ queryKey: ['owner-staff'] })
    } catch (requestError) {
      setStaffError(getSupabaseError(requestError))
    } finally {
      setBusy(false)
    }
  }

  const openStaffAction = (userId: string, mode: 'edit' | 'password' | 'delete' | 'transfer' | 'email') => {
    setStaffAction({ userId, mode })
    setStaffError(null)
    setStaffMessage(null)
  }

  const manageStaff = async (event: React.FormEvent<HTMLFormElement>, userId: string, mode: 'edit' | 'password' | 'delete' | 'transfer' | 'email') => {
    event.preventDefault()
    if (!supabase || !selectedLodgeId || busy) return
    const values = new FormData(event.currentTarget)
    const field = (key: string) => String(values.get(key) ?? '').trim()
    setBusy(true)
    setStaffError(null)
    setStaffMessage(null)
    try {
      if (mode === 'edit') {
        const phone = normalizeGuestPhone(field('phone'))
        if (!/^\+[1-9]\d{6,14}$/.test(phone)) throw new Error('Enter a valid mobile number with country code.')
        const { error } = await supabase.rpc('owner_update_staff_details', {
          p_lodge: selectedLodgeId, p_user: userId, p_full_name: field('fullName'),
          p_phone: phone, p_job_title: field('jobTitle'), p_employee_number: field('employeeNumber'),
          p_id_type: field('idType'), p_id_number: field('idNumber')
        })
        if (error) throw error
        setStaffMessage('Receptionist details updated.')
      } else if (mode === 'password') {
        const password = String(values.get('password') ?? '')
        if (password !== String(values.get('confirmation') ?? '')) throw new Error('Passwords do not match.')
        const result = await invokeStaff<{success: boolean}>({ action: 'resetPassword', lodgeId: selectedLodgeId, userId, password })
        if (!result.success) throw new Error('Password change was not confirmed.')
        setStaffMessage('Password changed. Share the new password privately.')
      } else if (mode === 'transfer') {
        const destination=field('destination')
        if(!destination || destination===selectedLodgeId)throw new Error('Choose another lodge.')
        const {error}=await supabase.rpc('owner_transfer_receptionist',{p_from:selectedLodgeId,p_to:destination,p_user:userId})
        if(error)throw error
        setCreatedAccount(null)
        setStaffMessage('Receptionist assigned to the selected lodge. Login ID and password are unchanged.')
      } else if (mode === 'email') {
        const result=await invokeStaff<{success:boolean}>({action:'setEmail',lodgeId:selectedLodgeId,userId,email:field('email').toLowerCase()})
        if(!result.success)throw new Error('Email change was not confirmed.')
        setStaffMessage('Login email saved. The receptionist can use either their ID or email.')
      } else {
        const { error } = await supabase.rpc('owner_delete_staff', { p_lodge: selectedLodgeId, p_user: userId })
        if (error) throw error
        setCreatedAccount(null)
        setStaffMessage('Receptionist removed. Historical records are retained.')
      }
      setStaffAction(null)
      await queryClient.invalidateQueries({ queryKey: ['owner-staff'] })
    } catch (requestError) {
      setStaffError(getSupabaseError(requestError))
    } finally {
      setBusy(false)
    }
  }

  if (lodgesQuery.error) return <p className="form-error" role="alert">{getSupabaseError(lodgesQuery.error)}</p>
  if (lodgesQuery.isPending) return <SkeletonCard lines={4} />
  if (lodges.length === 0) {
    return <EmptyState title="No lodges yet" description="Set up your lodge before creating reception accounts." />
  }

  return <div className="receptionists-page">
    {lodges.length > 1 && <label className="lodge-picker">Lodge
      <select value={selectedLodgeId ?? ''} disabled={busy} onChange={(event) => {
        setChosenLodge(event.target.value)
        setCreatedAccount(null)
        setStaffReason('')
        setStaffAction(null)
        setStaffError(null)
        setStaffMessage(null)
        setError(null)
        setMessage(null)
        requestId.current = crypto.randomUUID()
      }}>
        {lodges.map((lodge) => <option key={lodge.id} value={lodge.id}>{lodge.name}{lodge.ward ? ` · ${lodge.ward}` : ''}</option>)}
      </select>
    </label>}

    {error && <p className="form-error" role="alert">{error}</p>}
    {message && <p className="form-success" role="status">{message}</p>}

    {visibleCreated ? <section className="panel staff-created" aria-labelledby="staff-created-title">
      <div className="staff-created-summary">
        <CheckCircle2 size={26} aria-hidden="true" />
        <div>
          <h2 id="staff-created-title" ref={successHeading} tabIndex={-1}>Receptionist created</h2>
          <p>{visibleCreated.name}</p>
          <p className="muted-text">{selectedLodge?.name}</p>
        </div>
        {createdStaff && <StatusPill value={createdStaff.active ? 'ACTIVE' : 'SUSPENDED'} />}
      </div>
      <ReceptionistLogin key={visibleCreated.login} login={visibleCreated.login} />
      <p className="muted-text">Share the login ID and password privately.</p>
      <button type="button" className="primary staff-add-another" disabled={busy} onClick={() => setCreatedAccount(null)}><Plus size={18} aria-hidden="true" /> Add another receptionist</button>
    </section> : <section className="panel staff-create-form">
      <h2 className="panel-title">Create receptionist access{selectedLodge ? ` for ${selectedLodge.name}` : ''}</h2>
      <form key={selectedLodgeId} className="form-stack" onSubmit={(event) => void createAccess(event)}>
        <div className="form-grid">
          <TextField name="fullName" label="Full name" required minLength={2} maxLength={120} autoComplete="off" />
          <TextField name="phone" label="Mobile number" type="tel" required maxLength={25} placeholder="+255…" autoComplete="off" />
          <SelectField name="idType" label="ID type" options={['NIDA', 'Passport', 'Voter ID', 'Driving License']} defaultValue="NIDA" required />
          <TextField name="idNumber" label="ID number" required minLength={2} maxLength={100} autoComplete="off" />
          <PasswordField name="password" label="Initial password" required minLength={8} maxLength={72}
            autoComplete="new-password" hint="Use at least 8 characters. If you retry after an error, use the same password." />
          <TextField name="jobTitle" label="Job title" defaultValue="Receptionist" required maxLength={120} />
          <TextField name="employeeNumber" label="Employee number (optional)" maxLength={80} />
        </div>
        <div><SubmitButton busy={busy} disabled={!selectedLodge} className="primary staff-create-button" idle="Create access" pending="Creating…" /></div>
      </form>
    </section>}

    <section className="panel staff-directory" aria-labelledby="staff-directory-title">
      <h2 className="panel-title" id="staff-directory-title">Receptionists{selectedLodge ? ` at ${selectedLodge.name}` : ''}</h2>
      {staffMessage && <p className="form-success" role="status">{staffMessage}</p>}
      {staffError && !staffAction && <p className="form-error" role="alert">{staffError}</p>}
      {staffQuery.error ? <div className="staff-directory-error"><p className="form-error" role="alert">{getSupabaseError(staffQuery.error)}</p><button className="secondary" type="button" onClick={() => void staffQuery.refetch()}>Retry</button></div>
        : staffQuery.isPending
          ? <SkeletonCard lines={3} />
          : (staffQuery.data ?? []).length === 0
            ? <EmptyState title="No receptionists yet" />
            : <>
              <div className="staff-access-reason">
                <TextField label="Reason for access changes" value={staffReason} onChange={(event) => setStaffReason(event.target.value)} placeholder="e.g. Left the lodge" />
              </div>
              <div className="staff-list">
                {(staffQuery.data ?? []).map((staff) => <article className="staff-card" key={staff.id} aria-label={staff.full_name || 'Receptionist'}>
                  <div className="staff-card-header">
                    <div className="staff-card-name"><h3>{staff.full_name || 'Receptionist'}</h3><p>{staff.job_title}</p></div>
                    <StatusPill value={staff.active ? 'ACTIVE' : 'SUSPENDED'} />
                  </div>
                  {(staff.phone || staff.id_type) && <dl className="staff-details">
                    {staff.phone && <div><dt>Mobile</dt><dd>{staff.phone}</dd></div>}
                    {staff.id_type && <div><dt>ID</dt><dd>{staff.id_type} {staff.id_reference}</dd></div>}
                  </dl>}
                  {staff.login_id && <ReceptionistLogin key={staff.login_id} login={staff.login_id} />}
                  {staff.login_email&&<p className="muted-text" style={{overflowWrap:'anywhere'}}>Login email: {staff.login_email}</p>}
                  {staff.employee_number && <p className="muted-text">Employee no. {staff.employee_number}</p>}
                  {staffAction?.userId === staff.user_id ? <form className="staff-action-form form-stack" key={staffAction.mode} onSubmit={event => void manageStaff(event, staff.user_id, staffAction.mode)}>
                    <h4>{staffAction.mode === 'edit' ? 'Edit receptionist' : staffAction.mode === 'password' ? 'Change password' : staffAction.mode === 'transfer' ? 'Assign to another lodge' : staffAction.mode === 'email' ? 'Set login email' : 'Delete receptionist?'}</h4>
                    {staffError && <p className="form-error" role="alert">{staffError}</p>}
                    {staffAction.mode === 'edit' && <div className="form-grid">
                      <TextField name="fullName" label="Full name" defaultValue={staff.full_name ?? ''} required minLength={2} maxLength={120} autoComplete="off" />
                      <TextField name="phone" label="Mobile number" defaultValue={staff.phone ?? ''} type="tel" required maxLength={25} autoComplete="off" />
                      <SelectField name="idType" label="ID type" options={['NIDA', 'Passport', 'Voter ID', 'Driving License']} defaultValue={staff.id_type ?? 'NIDA'} required />
                      <TextField name="idNumber" label="New ID number (optional)" placeholder={staff.id_reference ?? ''} hint="Leave blank to keep the existing ID." minLength={2} maxLength={100} autoComplete="off" />
                      <TextField name="jobTitle" label="Job title" defaultValue={staff.job_title} required maxLength={120} />
                      <TextField name="employeeNumber" label="Employee number (optional)" defaultValue={staff.employee_number ?? ''} maxLength={80} />
                    </div>}
                    {staffAction.mode === 'password' && <>
                      <PasswordField name="password" label="New password" required minLength={8} maxLength={72} autoComplete="new-password" hint="At least 8 characters." />
                      <PasswordField name="confirmation" label="Confirm new password" required minLength={8} maxLength={72} autoComplete="new-password" />
                    </>}
                    {staffAction.mode === 'transfer' && <>
                      <label className="field">Destination lodge<select name="destination" required defaultValue=""><option value="" disabled>Select lodge</option>{lodges.filter(l=>l.id!==selectedLodgeId).map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
                      <p className="muted-text">Close any open cash shift before moving this receptionist.</p>
                    </>}
                    {staffAction.mode === 'email' && <TextField name="email" label="Receptionist email" type="email" defaultValue={staff.login_email??''} maxLength={254} required autoComplete="off"/>}
                    {staffAction.mode === 'delete' && <p>This removes sign-in access permanently. Existing guest, payment and audit records will be kept.</p>}
                    <div className="staff-actions">
                      <SubmitButton busy={busy} className={staffAction.mode === 'delete' ? 'danger' : 'primary'} idle={staffAction.mode === 'edit' ? 'Save changes' : staffAction.mode === 'password' ? 'Save password' : staffAction.mode === 'transfer' ? 'Assign lodge' : staffAction.mode === 'email' ? 'Save email' : 'Confirm delete'} pending="Saving…" />
                      <button type="button" className="secondary" disabled={busy} onClick={() => { setStaffAction(null); setStaffError(null) }}>Cancel</button>
                    </div>
                  </form> : <div className="staff-actions">
                    <button className="secondary staff-access-button" type="button" disabled={busy} onClick={() => openStaffAction(staff.user_id, 'edit')}><Pencil size={16} aria-hidden="true" /> Edit details</button>
                    <button className="secondary staff-access-button" type="button" disabled={busy} onClick={() => openStaffAction(staff.user_id, 'password')}><KeyRound size={16} aria-hidden="true" /> Change password</button>
                    <button className="secondary staff-access-button" type="button" disabled={busy} onClick={() => openStaffAction(staff.user_id, 'email')}><Mail size={16} aria-hidden="true"/> Login email</button>
                    {lodges.length>1&&<button className="secondary staff-access-button" type="button" disabled={busy} onClick={()=>openStaffAction(staff.user_id,'transfer')}><ArrowLeftRight size={16} aria-hidden="true"/> Assign lodge</button>}
                    <button className="secondary staff-access-button" type="button" disabled={busy} onClick={() => void setAccess(staff.user_id, !staff.active)}>{staff.active ? 'Suspend access' : 'Restore access'}</button>
                    <button className="danger staff-access-button" type="button" disabled={busy} onClick={() => openStaffAction(staff.user_id, 'delete')}><Trash2 size={16} aria-hidden="true" /> Delete</button>
                  </div>}
                </article>)}
              </div>
            </>}
    </section>
  </div>
}
