import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Drawer } from '../../components/Drawer'
import { SubmitButton, TextField } from '../../components/FormField'
import { JurisdictionFields } from '../../components/JurisdictionFields'
import { getSupabaseError, supabase } from '../../lib/supabase'

type OwnerRow = { user_id: string; full_name: string | null; email: string | null; account_status: string; email_verified: boolean }

export type LodgeJurisdiction = { id: string; parent_id: string | null; level: string; name: string }

export function RegisterLodgeForm({ jurisdictions, locationsPending, locationsError, onClose, onRegistered }: {
  jurisdictions: LodgeJurisdiction[]
  locationsPending: boolean
  locationsError: string | null
  onClose: () => void
  onRegistered: (name: string) => void
}) {
  const [location, setLocation] = useState({ region: '', district: '', council: '', ward: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [owner, setOwner] = useState('')
  const owners = useQuery({
    queryKey: ['admin-lodge-registration-owners'],
    queryFn: async () => {
      const client = supabase
      if (!client) throw new Error('Supabase is not configured.')
      const fetchPage = (offset: number) => client.from('profiles')
        .select('user_id,full_name,email,account_status,email_verified')
        .eq('role', 'LODGE_OWNER')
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
  const ownerRows = owners.data ?? []
  const eligible = (row: OwnerRow) => row.account_status === 'ACTIVE' && row.email_verified
  const ownerReason = (row: OwnerRow) => row.account_status !== 'ACTIVE'
    ? `account ${row.account_status.toLowerCase().replace(/_/g, ' ')}`
    : 'email not verified'
  const selected = ownerRows.find(row => row.user_id === owner)
  const ineligibleCount = ownerRows.filter(row => !eligible(row)).length
  const blockers: string[] = []
  if (owners.isPending) blockers.push('loading lodge owners')
  else if (ownerRows.length === 0) blockers.push('no lodge owner account exists yet')
  else if (!owner) blockers.push('choose an active, email-verified lodge owner')
  if (!location.ward) blockers.push('choose the ward')

  const register = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase || busy) return
    const form = new FormData(event.currentTarget)
    const value = (key: string) => String(form.get(key) ?? '').trim()
    const name = value('name')
    setBusy(true)
    setError(null)
    try {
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
  const submitBlocked = !!loadError || blockers.length > 0
  return <Drawer eyebrow="Lodges" title="Register lodge" onClose={() => { if (!busy) onClose() }}>
    <form className="form-stack" onSubmit={(event) => void register(event)}>
      <TextField label="Lodge name" name="name" minLength={2} maxLength={200} required />
      <label>Existing lodge owner
        <select name="owner" required value={owner} onChange={(event) => setOwner(event.target.value)}
          disabled={owners.isPending || ownerRows.length === 0}>
          <option value="" disabled>{owners.isPending ? 'Loading owners…' : 'Select an owner'}</option>
          {ownerRows.map(row => <option key={row.user_id} value={row.user_id} disabled={!eligible(row)}>
            {[row.full_name, row.email].filter(Boolean).join(' · ') || row.user_id}
            {eligible(row) ? '' : ` (${ownerReason(row)})`}
          </option>)}
        </select>
      </label>
      {!owners.isPending && ownerRows.length === 0 && <p>No lodge owner account exists yet. Create and activate one first.</p>}
      {ineligibleCount > 0 && <p>{ineligibleCount === ownerRows.length
        ? 'Every lodge owner account is inactive or unverified, so none can be selected.'
        : `${ineligibleCount} lodge owner account(s) are inactive or unverified and cannot be selected.`}</p>}
      {selected && !eligible(selected) && <p role="alert">{selected.full_name || selected.email} is not eligible: {ownerReason(selected)}.</p>}
      {locationsPending && <p role="status">Loading locations…</p>}
      <JurisdictionFields rows={jurisdictions} value={location} onChange={setLocation} />
      <TextField label="Street or address" name="street" maxLength={200} />
      <TextField label="TIN" name="tin" pattern="[0-9]{3}-[0-9]{3}-[0-9]{3}" placeholder="123-456-789" required />
      <TextField label="Business licence number" name="licence" maxLength={100} required />
      <TextField label="Reason for registration" name="reason" minLength={3} maxLength={500} required />
      {(loadError || error) && <p className="form-error" role="alert">{loadError || error}</p>}
      {blockers.length > 0 && !loadError && <p role="status">Cannot submit yet: {blockers.join('; ')}.</p>}
      <SubmitButton busy={busy} disabled={submitBlocked}
        idle="Submit for approval" pending="Registering…" />
    </form>
  </Drawer>
}
