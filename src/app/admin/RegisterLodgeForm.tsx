import { useRef, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Drawer } from '../../components/Drawer'
import { SubmitButton, TextField } from '../../components/FormField'
import { JurisdictionFields } from '../../components/JurisdictionFields'
import { getSupabaseError, supabase } from '../../lib/supabase'

export type LodgeJurisdiction = { id: string; parent_id: string | null; level: string; name: string }

export function RegisterLodgeForm({ jurisdictions, locationsPending, locationsError, onClose, onRegistered }: {
  jurisdictions: LodgeJurisdiction[]
  locationsPending: boolean
  locationsError: string | null
  onClose: () => void
  onRegistered: (name: string, ownerInvited?: boolean) => void
}) {
  const [location, setLocation] = useState({ region: '', district: '', council: '', ward: '' })
  const [ownerMode, setOwnerMode] = useState<'EXISTING' | 'NEW'>('EXISTING')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const requestId = useRef(crypto.randomUUID())
  const owners = useQuery({
    queryKey: ['admin-lodge-registration-owners'],
    queryFn: async () => {
      const client = supabase
      if (!client) throw new Error('Supabase is not configured.')
      const fetchPage = (offset: number) => client.from('profiles').select('user_id,full_name,email')
        .eq('role', 'LODGE_OWNER').eq('account_status', 'ACTIVE').eq('email_verified', true)
        .order('full_name').order('user_id').range(offset, offset + 499)
      const first = await fetchPage(0)
      if (first.error) throw first.error
      const rows = [...first.data]
      for (let offset = 500; rows.length === offset; offset += 500) {
        const page = await fetchPage(offset)
        if (page.error) throw page.error
        rows.push(...page.data)
      }
      return rows
    }
  })
  const inviteOwner = owners.isSuccess && (!owners.data.length || ownerMode === 'NEW')

  const register = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase || busy) return
    const form = new FormData(event.currentTarget)
    const value = (key: string) => String(form.get(key) ?? '').trim()
    const name = value('name')
    setBusy(true)
    setError(null)
    try {
      if (inviteOwner) {
        const { data: invitation, error: inviteError } = await supabase.functions.invoke('admin-provision-user', {
          body: {
            email: value('ownerEmail'),
            fullName: value('ownerName'),
            role: 'LODGE_OWNER',
            reason: value('reason'),
            idempotencyKey: requestId.current
          }
        })
        if (inviteError) {
          const response = (inviteError as { context?: Response }).context
          const result = await response?.json().catch(() => null)
          throw new Error(typeof result?.error === 'string' ? result.error : getSupabaseError(inviteError))
        }
        if (typeof invitation?.invitationId !== 'string') {
          throw new Error('The owner invitation was not confirmed. Retry with the same details.')
        }
        const { data: applicationId, error: applicationError } = await supabase.rpc('admin_create_owner_lodge_application', {
          p_invitation: invitation.invitationId,
          p_phone: value('ownerPhone'),
          p_lodge_name: name,
          p_region: location.region,
          p_district: location.district,
          p_council: location.council,
          p_ward: location.ward,
          p_street: value('street') || null,
          p_tin: value('tin'),
          p_license_no: value('licence'),
          p_reason: value('reason')
        })
        if (applicationError) throw applicationError
        if (!applicationId) throw new Error('The owner was invited, but the lodge application was not saved. Retry with the same details.')
        onRegistered(name, true)
        return
      }

      const { error: requestError } = await supabase.rpc('admin_register_lodge', {
        p_name: name, p_owner: value('owner'), p_region: location.region, p_district: location.district,
        p_council: location.council, p_ward: location.ward, p_street: value('street') || null,
        p_tin: value('tin'), p_license_no: value('licence'), p_reason: value('reason')
      })
      if (requestError) throw requestError
      onRegistered(name)
    } catch (requestError) {
      setError(getSupabaseError(requestError))
    } finally {
      setBusy(false)
    }
  }

  const loadError = locationsError || (owners.error ? getSupabaseError(owners.error) : null)
  return <Drawer eyebrow="Lodges" title="Register lodge" onClose={() => { if (!busy) onClose() }}>
    <form className="form-stack" onSubmit={(event) => void register(event)}>
      <TextField label="Lodge name" name="name" minLength={2} maxLength={200} required />
      {owners.isSuccess && owners.data.length > 0 && <label>Owner account
        <select value={ownerMode} onChange={(event) => {
          if (event.currentTarget.value === 'EXISTING' || event.currentTarget.value === 'NEW') {
            setOwnerMode(event.currentTarget.value)
          }
        }}>
          <option value="EXISTING">Choose an active owner</option>
          <option value="NEW">Invite a new owner</option>
        </select>
      </label>}
      {inviteOwner ? <>
        <p className="muted-text">The owner will receive an email invitation. They must verify their email, complete the application and upload business documents before approval creates the lodge.</p>
        <TextField label="Owner full name" name="ownerName" minLength={2} maxLength={120} required />
        <TextField label="Owner email" name="ownerEmail" type="email" maxLength={254} required />
        <TextField label="Owner phone" name="ownerPhone" type="tel" minLength={5} maxLength={32} required />
      </> : <label>Active lodge owner
        <select name="owner" required defaultValue="" disabled={!owners.data?.length}>
          <option value="" disabled>{owners.isPending ? 'Loading owners…' : 'Select an owner'}</option>
          {owners.data?.map(owner => <option key={owner.user_id} value={owner.user_id}>
            {[owner.full_name, owner.email].filter(Boolean).join(' · ') || owner.user_id}
          </option>)}
        </select>
      </label>}
      {locationsPending && <p role="status">Loading locations…</p>}
      <JurisdictionFields rows={jurisdictions} value={location} onChange={setLocation} />
      <TextField label="Street or address" name="street" maxLength={200} />
      <TextField label="TIN" name="tin" pattern="[0-9]{3}-[0-9]{3}-[0-9]{3}" placeholder="123-456-789" required />
      <TextField label="Business licence number" name="licence" maxLength={100} required />
      <TextField label="Reason for registration" name="reason" minLength={3} maxLength={500} required />
      {(loadError || error) && <p className="form-error" role="alert">{loadError || error}</p>}
      <SubmitButton busy={busy} disabled={!!loadError || owners.isPending || (!inviteOwner && !owners.data?.length) || !location.ward}
        idle="Submit for approval" pending="Registering…" />
    </form>
  </Drawer>
}
