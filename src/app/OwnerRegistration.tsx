import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { getSupabaseError, fetchAuthProfile, supabase } from '../lib/supabase'
import { useAppStore } from '../stores/appStore'
import { AuthLayout } from '../components/AuthLayout'
import { PasswordField, SubmitButton, TextField } from '../components/FormField'
import { EmptyState } from '../components/EmptyState'
import { StatusPill } from '../components/StatusPill'
import { SkeletonCard, SkeletonTable } from '../components/Skeleton'
import { shortId } from '../lib/format'

const requiredDocuments = [
  { kind: 'BUSINESS_LICENSE', label: 'Business license' },
  { kind: 'TIN_CERTIFICATE', label: 'TIN certificate' }
] as const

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
      navigate(profile.role === 'LODGE_OWNER' ? '/owner/onboarding' : ({
        RECEPTIONIST: '/reception/dashboard',
        LODGE_OWNER: '/owner/dashboard',
        COUNCIL_OFFICER: '/council/dashboard',
        TRA_OFFICER: '/tra/dashboard',
        SYSTEM_ADMIN: '/admin/dashboard'
      }[profile.role]), { replace: true })
    } catch (requestError) {
      setError(getSupabaseError(requestError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout
      title="Set your password"
      description="Choose a password for your LodgeLedger account."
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

export function OwnerOnboardingPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const setAuthenticatedProfile = useAppStore((state) => state.setAuthenticatedProfile)
  const accountStatus = useAppStore((state) => state.accountStatus)
  const requestId = useRef(crypto.randomUUID())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [selectedDocuments, setSelectedDocuments] = useState<Record<string, File | null>>({})
  const [selectedRegion, setSelectedRegion] = useState('')
  const [selectedDistrict, setSelectedDistrict] = useState('')
  const [selectedCouncil, setSelectedCouncil] = useState('')
  const [selectedWard, setSelectedWard] = useState('')
  const userQuery = useQuery({
    queryKey: ['owner-registration-user'],
    enabled: Boolean(supabase),
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error: userError } = await supabase.auth.getUser()
      if (userError) throw userError
      if (!data.user) throw new Error('Sign in to continue the lodge registration.')
      return data.user
    }
  })
  const applicationQuery = useQuery({
    queryKey: ['owner-registration-application', userQuery.data?.id],
    enabled: Boolean(supabase && userQuery.data),
    queryFn: async () => {
      if (!supabase || !userQuery.data) throw new Error('Owner registration is not available.')
      const { data, error: requestError } = await supabase.from('owner_registration_applications')
        .select('id,owner_name,email,phone,lodge_name,region,district,council,ward,street,tin,license_no,status,review_reason,submitted_at')
        .eq('applicant_id', userQuery.data.id)
        .maybeSingle()
      if (requestError) throw requestError
      return data
    }
  })
  const jurisdictionsQuery = useQuery({
    queryKey: ['owner-active-jurisdictions'],
    enabled: Boolean(supabase && userQuery.data),
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const pageSize = 500
      const fetchPage = async (offset: number) => {
        const { data, error: requestError } = await supabase!.from('geographic_jurisdictions')
          .select('id,parent_id,level,name,active')
          .eq('active', true)
          .order('name')
          .order('id')
          .range(offset, offset + pageSize - 1)
        if (requestError) throw requestError
        return data
      }
      const jurisdictions = await fetchPage(0)
      let offset = jurisdictions.length
      while (offset > 0 && offset % pageSize === 0) {
        const page = await fetchPage(offset)
        jurisdictions.push(...page)
        if (page.length < pageSize) break
        offset += page.length
      }
      return jurisdictions
    }
  })
  useEffect(() => {
    const application = applicationQuery.data
    const jurisdictions = jurisdictionsQuery.data
    if (!application || !jurisdictions || selectedRegion) return
    const region = jurisdictions.find((item) => item.level === 'REGION' && item.name.toLowerCase() === application.region.toLowerCase())
    const district = region && jurisdictions.find((item) =>
      item.parent_id === region.id && item.level === 'DISTRICT' && item.name.toLowerCase() === application.district.toLowerCase()
    )
    const council = district && jurisdictions.find((item) =>
      item.parent_id === district.id && item.level === 'COUNCIL' && item.name.toLowerCase() === application.council.toLowerCase()
    )
    const ward = council && jurisdictions.find((item) =>
      item.parent_id === council.id && item.level === 'WARD' && item.name.toLowerCase() === application.ward.toLowerCase()
    )
    if (region && district && council && ward) {
      setSelectedRegion(region.id)
      setSelectedDistrict(district.id)
      setSelectedCouncil(council.id)
      setSelectedWard(ward.id)
    }
  }, [applicationQuery.data, jurisdictionsQuery.data, selectedRegion])
  const documentsQuery = useQuery({
    queryKey: ['owner-registration-documents', applicationQuery.data?.id],
    enabled: Boolean(supabase && applicationQuery.data),
    queryFn: async () => {
      if (!supabase || !applicationQuery.data) return []
      const { data, error: requestError } = await supabase.from('business_verification_documents')
        .select('id,document_kind,verification_status,created_at')
        .eq('application_id', applicationQuery.data.id)
      if (requestError) throw requestError
      return data
    }
  })

  const refreshAccount = async () => {
    if (!supabase || !userQuery.data) return
    setBusy(true)
    setError(null)
    try {
      const profile = await fetchAuthProfile(userQuery.data.id)
      setAuthenticatedProfile(profile)
      if (profile.accountStatus === 'ACTIVE') navigate('/owner/dashboard', { replace: true })
      else await queryClient.invalidateQueries({ queryKey: ['owner-registration-application'] })
    } catch (requestError) {
      setError(getSupabaseError(requestError))
    } finally {
      setBusy(false)
    }
  }

  const submitApplication = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase) {
      setError('Supabase is not configured.')
      return
    }
    const form = new FormData(event.currentTarget)
    const jurisdictions = jurisdictionsQuery.data ?? []
    const region = jurisdictions.find((item) => item.id === selectedRegion)
    const district = jurisdictions.find((item) => item.id === selectedDistrict)
    const council = jurisdictions.find((item) => item.id === selectedCouncil)
    const ward = jurisdictions.find((item) => item.id === selectedWard)
    if (!region || region.level !== 'REGION' || !district || district.level !== 'DISTRICT' || district.parent_id !== region.id || !council || council.level !== 'COUNCIL' || council.parent_id !== district.id || !ward || ward.level !== 'WARD' || ward.parent_id !== council.id) {
      setError('Choose an active region, district, council, and ward configured by the administrator.')
      return
    }
    const values = {
      p_owner_name: String(form.get('ownerName') ?? '').trim(),
      p_phone: String(form.get('phone') ?? '').trim(),
      p_lodge_name: String(form.get('lodgeName') ?? '').trim(),
      p_region: region.name,
      p_district: district.name,
      p_council: council.name,
      p_ward: ward.name,
      p_street: String(form.get('street') ?? '').trim() || null,
      p_tin: String(form.get('tin') ?? '').trim(),
      p_license_no: String(form.get('licenseNo') ?? '').trim(),
      p_request: requestId.current
    }
    setBusy(true)
    setError(null)
    try {
      const { error: requestError } = await supabase.rpc('submit_owner_application', values)
      if (requestError) throw requestError
      requestId.current = crypto.randomUUID()
      await queryClient.invalidateQueries({ queryKey: ['owner-registration-application'] })
    } catch (requestError) {
      setError(getSupabaseError(requestError))
    } finally {
      setBusy(false)
    }
  }

  const uploadDocuments = async () => {
    if (!supabase || !userQuery.data || !applicationQuery.data) {
      setError('Submit the lodge application before uploading its documents.')
      return
    }
    const pending = requiredDocuments.filter(({ kind }) => selectedDocuments[kind])
    if (!pending.length) {
      setError('Choose a business license or TIN certificate to upload.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      for (const { kind } of pending) {
        const file = selectedDocuments[kind]
        if (!file) continue
        if (file.size > 10 * 1024 * 1024) throw new Error(`${kind}: file must be 10 MB or smaller.`)
        const extension = file.name.split('.').pop()?.toLowerCase()
        if (!extension || !['pdf', 'png', 'jpg', 'jpeg'].includes(extension)) {
          throw new Error(`${kind}: upload a PDF, PNG, or JPEG file.`)
        }
        if (!['application/pdf', 'image/png', 'image/jpeg'].includes(file.type)) {
          throw new Error(`${kind}: the selected file type is not supported.`)
        }
        const objectName = `${userQuery.data.id}/${applicationQuery.data.id}/${kind.toLowerCase()}/${crypto.randomUUID()}.${extension}`
        const { error: uploadError } = await supabase.storage
          .from('owner-registration-documents')
          .upload(objectName, file, { contentType: file.type, upsert: false })
        if (uploadError) throw uploadError
        const { error: registerError } = await supabase.rpc('register_business_document', {
          p_application: applicationQuery.data.id,
          p_document_kind: kind,
          p_object_name: objectName,
          p_request: crypto.randomUUID()
        })
        if (registerError) {
          const { error: cleanupError } = await supabase.storage.from('owner-registration-documents').remove([objectName])
          if (cleanupError) throw new Error(`${getSupabaseError(registerError)} Cleanup also failed: ${getSupabaseError(cleanupError)}`)
          throw registerError
        }
        setSelectedDocuments((previous) => ({ ...previous, [kind]: null }))
      }
      await queryClient.invalidateQueries({ queryKey: ['owner-registration-documents'] })
    } catch (requestError) {
      setError(getSupabaseError(requestError))
    } finally {
      setBusy(false)
    }
  }

  const application = applicationQuery.data
  const isEditable = !application || application.status === 'NEEDS_CORRECTION'
  const errors = userQuery.error ?? applicationQuery.error ?? jurisdictionsQuery.error ?? documentsQuery.error

  return <main className="page-content">  <div className="section-heading">
  <div><p className="eyebrow">Business verification</p><h1>{t('ownerRegistration.lodgeTitle')}</h1></div>
  <button className="secondary" type="button" disabled={busy} onClick={() => void refreshAccount()}>{t('ownerRegistration.refreshStatus')}</button>
  </div>
  {accountStatus === 'PENDING_VERIFICATION' && <p className="warning-text">Verify the invitation email address before submitting business details.</p>}
  {errors && <p className="form-error" role="alert">{getSupabaseError(errors)}</p>}
  {error && <p className="form-error" role="alert">{error}</p>}
  {application && <article className="panel"><div className="panel-head"><h2>{t('ownerRegistration.applicationStatus')}</h2><span className="status reserved">{application.status.replaceAll('_', ' ')}</span></div>
    <p>{application.review_reason || 'Your application and documents are being reviewed.'}</p>
    {application.submitted_at && <small>Submitted {new Date(application.submitted_at).toLocaleString()}</small>}
    {application.status === 'APPROVED' && <button className="primary" type="button" onClick={() => void refreshAccount()}>Continue to workspace</button>}
  </article>}
  {isEditable && <article className="panel"><h2>{application ? 'Update application' : t('ownerRegistration.businessDetails')}</h2>
    <form onSubmit={(event) => void submitApplication(event)}>
      <div className="form-grid">
        <label>Owner name<input name="ownerName" required minLength={2} maxLength={200} defaultValue={application?.owner_name ?? ''} /></label>
        <label>Phone<input name="phone" type="tel" required minLength={5} maxLength={32} defaultValue={application?.phone ?? ''} /></label>
        <label>Lodge name<input name="lodgeName" required minLength={2} maxLength={200} defaultValue={application?.lodge_name ?? ''} /></label>
        <label>Region<select value={selectedRegion} required onChange={(event) => {
          setSelectedRegion(event.currentTarget.value)
          setSelectedDistrict('')
          setSelectedCouncil('')
          setSelectedWard('')
        }}><option value="" disabled>Select region</option>{(jurisdictionsQuery.data ?? []).filter((item) => item.level === 'REGION').map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label>District<select value={selectedDistrict} required disabled={!selectedRegion} onChange={(event) => {
          setSelectedDistrict(event.currentTarget.value)
          setSelectedCouncil('')
          setSelectedWard('')
        }}><option value="" disabled>Select district</option>{(jurisdictionsQuery.data ?? []).filter((item) => item.parent_id === selectedRegion && item.level === 'DISTRICT').map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label>Council<select value={selectedCouncil} required disabled={!selectedDistrict} onChange={(event) => {
          setSelectedCouncil(event.currentTarget.value)
          setSelectedWard('')
        }}><option value="" disabled>Select council</option>{(jurisdictionsQuery.data ?? []).filter((item) => item.parent_id === selectedDistrict && item.level === 'COUNCIL').map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label>Ward<select value={selectedWard} required disabled={!selectedCouncil} onChange={(event) => setSelectedWard(event.currentTarget.value)}><option value="" disabled>Select ward</option>{(jurisdictionsQuery.data ?? []).filter((item) => item.parent_id === selectedCouncil && item.level === 'WARD').map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label>Street / area<input name="street" maxLength={200} defaultValue={application?.street ?? ''} /></label>
        <label>TIN<input name="tin" inputMode="numeric" placeholder="123-456-789" pattern="[0-9]{3}-[0-9]{3}-[0-9]{3}" required defaultValue={application?.tin ?? ''} /></label>
        <label>Business license number<input name="licenseNo" required minLength={2} maxLength={100} defaultValue={application?.license_no ?? ''} /></label>
      </div>
      <SubmitButton busy={busy} disabled={accountStatus === 'PENDING_VERIFICATION'} className="primary" idle="Submit application" pending="Saving…" />
    </form>
  </article>}
  {application && <article className="panel"><h2>{t('ownerRegistration.documents')}</h2>
    <p>Files are stored in a private bucket and accessible only to you and authorized reviewers.</p>
    <div className="form-grid">{requiredDocuments.map(({ kind, label }) => {
      const document = (documentsQuery.data ?? []).find((item) => item.document_kind === kind)
      return <label key={kind}>{label}{document && <small> · {document.verification_status}</small>}
        <input type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
          onChange={(event) => setSelectedDocuments((previous) => ({ ...previous, [kind]: event.target.files?.[0] ?? null }))} />
      </label>
    })}</div>
    <button className="secondary" type="button" disabled={busy || !requiredDocuments.some(({ kind }) => selectedDocuments[kind])} onClick={() => void uploadDocuments()}>
      {busy ? 'Uploading…' : 'Upload selected documents'}
    </button>
  </article>}
  </main>
}

export function OwnerStaffPage() {
  const activeLodgeId = useAppStore((state) => state.lodgeId)
  const queryClient = useQueryClient()
  const requestId = useRef(crypto.randomUUID())
  const [chosenLodge, setChosenLodge] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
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
  const selectedLodgeId = chosenLodge ?? activeLodgeId ?? lodges[0]?.id ?? null
  const selectedLodge = lodges.find((lodge) => lodge.id === selectedLodgeId) ?? null

  const staffQuery = useQuery({
    queryKey: ['owner-staff', selectedLodgeId],
    enabled: Boolean(supabase && selectedLodgeId),
    queryFn: async () => {
      if (!supabase || !selectedLodgeId) throw new Error('Choose a lodge first.')
      const { data, error: requestError } = await supabase.from('staff_members')
        .select('id,user_id,job_title,active')
        .eq('lodge_id', selectedLodgeId)
        .order('created_at', { ascending: false })
      if (requestError) throw requestError
      return data
    }
  })

  const invite = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase || !selectedLodgeId) {
      setError('Choose a lodge first.')
      return
    }
    const form = event.currentTarget
    const values = new FormData(form)
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      const { error: inviteError } = await supabase.functions.invoke('admin-provision-user', {
        body: {
          email: String(values.get('email') ?? '').trim(),
          fullName: String(values.get('fullName') ?? '').trim(),
          role: 'RECEPTIONIST',
          lodgeId: selectedLodgeId,
          jobTitle: String(values.get('jobTitle') ?? '').trim(),
          employeeNumber: String(values.get('employeeNumber') ?? '').trim(),
          reason: String(values.get('reason') ?? '').trim(),
          idempotencyKey: requestId.current
        }
      })
      if (inviteError) throw inviteError
      requestId.current = crypto.randomUUID()
      form.reset()
      setMessage('Invitation sent. Access turns on once the receptionist verifies their email.')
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

  if (lodgesQuery.isPending) return <SkeletonCard lines={4} />
  if (lodges.length === 0) {
    return <EmptyState title="No lodges yet" description="Your administrator sets up your lodges. Receptionists can be added once a lodge exists." />
  }

  return <>
    <div className="section-heading">
      <div><h2 className="panel-title">Receptionists</h2><p className="muted-text">Invite and manage receptionists for each lodge you own.</p></div>
    </div>
    {lodges.length > 1 && <label className="lodge-picker">Lodge
      <select value={selectedLodgeId ?? ''} onChange={(event) => setChosenLodge(event.target.value)}>
        {lodges.map((lodge) => <option key={lodge.id} value={lodge.id}>{lodge.name}{lodge.ward ? ` · ${lodge.ward}` : ''}</option>)}
      </select>
    </label>}

    {error && <p className="form-error" role="alert">{error}</p>}
    {message && <p className="form-success" role="status">{message}</p>}

    <section className="panel">
      <h2 className="panel-title">Invite a receptionist{selectedLodge ? ` for ${selectedLodge.name}` : ''}</h2>
      <form className="form-stack" onSubmit={(event) => void invite(event)} noValidate>
        <div className="form-grid">
          <TextField name="fullName" label="Full name" required minLength={2} maxLength={120} autoComplete="off" />
          <TextField name="email" type="email" label="Email" required maxLength={254} autoComplete="off" />
          <TextField name="jobTitle" label="Job title" defaultValue="Receptionist" required maxLength={120} />
          <TextField name="employeeNumber" label="Employee number (optional)" maxLength={80} />
          <TextField name="reason" label="Note (optional)" maxLength={500} />
        </div>
        <div><SubmitButton busy={busy} disabled={!selectedLodgeId} className="primary" idle="Send invitation" pending="Sending…" /></div>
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
          ? <EmptyState title="No receptionists yet" description="Invite a receptionist above. They appear here once they join." />
          : <div className="table-wrap"><table>
            <thead><tr><th>Person</th><th>Job title</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {(staffQuery.data ?? []).map((staff) => <tr key={staff.id}>
                <td><span title={staff.user_id}>{shortId(staff.user_id)}</span></td>
                <td>{staff.job_title}</td>
                <td><StatusPill value={staff.active ? 'ACTIVE' : 'SUSPENDED'} /></td>
                <td><button className="secondary" type="button" disabled={busy} onClick={() => void setAccess(staff.user_id, !staff.active)}>{staff.active ? 'Suspend' : 'Restore'}</button></td>
              </tr>)}
            </tbody>
          </table></div>}
    </section>
  </>
}
