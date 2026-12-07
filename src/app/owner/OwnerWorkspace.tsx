import { useMemo, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { BedDouble, FileText, Pencil, Send } from 'lucide-react'
import { getSupabaseError, supabase } from '../../lib/supabase'
import { Drawer } from '../../components/Drawer'
import { EmptyState } from '../../components/EmptyState'
import { SubmitButton, TextField } from '../../components/FormField'
import { Kpi } from '../../components/Kpi'
import { StatusPill } from '../../components/StatusPill'
import { SkeletonKpiRow, SkeletonTable } from '../../components/Skeleton'
import { formatWholeTzs } from '../../lib/payments'

const client = () => {
  if (!supabase) throw new Error('Supabase is not configured.')
  return supabase
}

type RoomRow = { id: string; number: string; room_type: string; rate: number; status: string; max_occupancy: number; additional_guest_charge: number }

export function OwnerRoomsPage({ lodgeId }: { lodgeId: string }) {
  const [editing, setEditing] = useState<RoomRow | null>(null)
  const rooms = useQuery({
    queryKey: ['owner-rooms', lodgeId],
    queryFn: async () => {
      const { data, error } = await client().from('rooms')
        .select('id,number,room_type,rate,status,max_occupancy,additional_guest_charge')
        .eq('lodge_id', lodgeId).order('number')
      if (error) throw error
      return data as RoomRow[]
    }
  })
  const list = useMemo(() => rooms.data ?? [], [rooms.data])
  const maintenance = list.filter((room) => room.status === 'Maintenance').length
  return <>
    <div className="section-heading"><div><p className="eyebrow">Your lodge</p><h2>Rooms</h2></div></div>
    {rooms.error && <p className="form-error" role="alert">{getSupabaseError(rooms.error)}</p>}
    {rooms.isPending ? <SkeletonKpiRow count={3} /> : <div className="kpi-grid">
      <Kpi label="Rooms" value={String(list.length)} />
      <Kpi label="Under maintenance" value={String(maintenance)} tone={maintenance > 0 ? 'warning' : 'neutral'} />
    </div>}
    <article className="panel">
      <div className="panel-head"><h3>Room setup</h3><span className="access-note">Capacity and extra guest charge</span></div>
      {rooms.isPending ? <SkeletonTable columns={7} /> : list.length === 0 ? (
        <EmptyState title="No rooms yet" description="Rooms appear here once the lodge has been set up." />
      ) : (
        <div className="table-wrap"><table>
          <thead><tr><th>Room</th><th>Type</th><th>Status</th><th>Rate</th><th>Max guests</th><th>Extra guest</th><th><span className="sr-only">Action</span></th></tr></thead>
          <tbody>{list.map((room) => <tr key={room.id}>
            <td><b>{room.number}</b></td>
            <td>{room.room_type}</td>
            <td><StatusPill value={room.status} /></td>
            <td>{formatWholeTzs(Number(room.rate))}</td>
            <td>{room.max_occupancy}</td>
            <td>{formatWholeTzs(Number(room.additional_guest_charge))}</td>
            <td><button type="button" className="secondary" onClick={() => setEditing(room)}><Pencil size={16} aria-hidden="true" /> Edit capacity</button></td>
          </tr>)}</tbody>
        </table></div>
      )}
    </article>
    {editing && <CapacityDrawer room={editing} onClose={() => setEditing(null)} lodgeId={lodgeId} />}
  </>
}

function CapacityDrawer({ room, lodgeId, onClose }: { room: RoomRow; lodgeId: string; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [maxOccupancy, setMaxOccupancy] = useState(String(room.max_occupancy))
  const [charge, setCharge] = useState(String(room.additional_guest_charge))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError(null)
    const guests = Number(maxOccupancy)
    const extra = Number(charge)
    if (!Number.isSafeInteger(guests) || guests < 1 || guests > 20) { setError('Maximum guests must be a whole number from 1 to 20.'); return }
    if (!Number.isSafeInteger(extra) || extra < 0) { setError('The extra guest charge must be a whole amount, zero or more.'); return }
    setBusy(true)
    try {
      // Setting capacity is a plain update, so repeating it is harmless.
      const { error: rpcError } = await client().rpc('configure_room_capacity', { p_room: room.id, p_max_occupancy: guests, p_additional_guest_charge: extra })
      if (rpcError) throw rpcError
      setDone(true)
      await queryClient.invalidateQueries({ queryKey: ['owner-rooms', lodgeId] })
    } catch (requestError) {
      setError(getSupabaseError(requestError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer eyebrow={`Room ${room.number} · ${room.room_type}`} title={done ? 'Capacity saved' : 'Edit capacity'} onClose={onClose} footer={done ? (
      <button type="button" className="primary" onClick={onClose}>Done</button>
    ) : (<>
      <button type="button" className="secondary" onClick={onClose}>Cancel</button>
      <SubmitButton busy={busy} form="capacity-form" className="primary" idle="Save capacity" pending="Saving…" />
    </>)}>
      {done ? <p className="drawer-note">The room capacity is updated for new stays.</p> : <>
        <form id="capacity-form" className="form-grid" onSubmit={(event) => void submit(event)}>
          <TextField name="max" type="number" inputMode="numeric" min={1} max={20} step={1} label="Maximum guests" value={maxOccupancy} disabled={busy} onChange={(event) => setMaxOccupancy(event.target.value)} />
          <TextField name="charge" type="number" inputMode="numeric" min={0} step={1} label="Extra guest charge per night (TZS)" value={charge} disabled={busy} onChange={(event) => setCharge(event.target.value)} />
        </form>
        {error && <p className="form-error" role="alert">{error}</p>}
      </>}
    </Drawer>
  )
}

type ComplianceRow = { id: string; record_type: string; period_start: string | null; period_end: string | null; status: string; reference: string | null; created_at: string }

export function OwnerCompliancePage({ lodgeId }: { lodgeId: string }) {
  const records = useQuery({
    queryKey: ['owner-compliance', lodgeId],
    queryFn: async () => {
      const { data, error } = await client().from('compliance_records')
        .select('id,record_type,period_start,period_end,status,reference,created_at')
        .eq('lodge_id', lodgeId).order('created_at', { ascending: false })
      if (error) throw error
      return data as ComplianceRow[]
    }
  })
  const list = records.data ?? []
  return <>
    <div className="section-heading"><div><p className="eyebrow">Your lodge</p><h2>Compliance</h2></div></div>
    {records.error && <p className="form-error" role="alert">{getSupabaseError(records.error)}</p>}
    <article className="panel">
      <div className="panel-head"><h3>Compliance records</h3><span className="access-note">Maintained by the lodge's authorities</span></div>
      {records.isPending ? <SkeletonTable columns={5} /> : list.length === 0 ? (
        <EmptyState title="No compliance records" description="Compliance records for this lodge appear here when they are opened." />
      ) : (
        <div className="table-wrap"><table>
          <thead><tr><th>Type</th><th>Period</th><th>Status</th><th>Reference</th><th>Opened</th></tr></thead>
          <tbody>{list.map((row) => <tr key={row.id}>
            <td>{row.record_type}</td>
            <td>{row.period_start ? `${row.period_start} to ${row.period_end ?? '…'}` : '—'}</td>
            <td><StatusPill value={row.status} /></td>
            <td>{row.reference ?? '—'}</td>
            <td>{new Date(row.created_at).toLocaleDateString()}</td>
          </tr>)}</tbody>
        </table></div>
      )}
    </article>
  </>
}

type ShiftRow = { id: string; user_id: string; opened_at: string; closed_at: string | null; opening_cash: number; expected_cash: number | null; counted_cash: number | null; difference: number | null }
type StaffRow = { user_id: string; job_title: string | null }

export function OwnerStaffLogsPage({ lodgeId }: { lodgeId: string }) {
  const shifts = useQuery({
    queryKey: ['owner-shifts', lodgeId],
    queryFn: async () => {
      const { data, error } = await client().from('staff_shifts')
        .select('id,user_id,opened_at,closed_at,opening_cash,expected_cash,counted_cash,difference')
        .eq('lodge_id', lodgeId).order('opened_at', { ascending: false }).limit(100)
      if (error) throw error
      return data as ShiftRow[]
    }
  })
  const staff = useQuery({
    queryKey: ['owner-staff-titles', lodgeId],
    queryFn: async () => {
      const { data, error } = await client().from('staff_members').select('user_id,job_title').eq('lodge_id', lodgeId)
      if (error) throw error
      return data as StaffRow[]
    }
  })
  const titles = useMemo(() => new Map((staff.data ?? []).map((row) => [row.user_id, row.job_title ?? 'Staff'])), [staff.data])
  const list = shifts.data ?? []
  const shortfalls = list.filter((row) => row.difference !== null && Number(row.difference) < 0).length
  const loadError = shifts.error ?? staff.error
  return <>
    <div className="section-heading"><div><p className="eyebrow">Your lodge</p><h2>Staff shift logs</h2></div></div>
    {loadError && <p className="form-error" role="alert">{getSupabaseError(loadError)}</p>}
    {shifts.isPending ? <SkeletonKpiRow count={2} /> : <div className="kpi-grid">
      <Kpi label="Shifts shown" value={String(list.length)} note="Latest 100" />
      <Kpi label="Closed short" value={String(shortfalls)} tone={shortfalls > 0 ? 'warning' : 'neutral'} note="Counted cash below expected" />
    </div>}
    <article className="panel">
      <div className="panel-head"><h3>Shifts</h3></div>
      {shifts.isPending ? <SkeletonTable columns={6} /> : list.length === 0 ? (
        <EmptyState title="No shifts yet" description="Shifts opened by your staff appear here." />
      ) : (
        <div className="table-wrap"><table>
          <thead><tr><th>Staff</th><th>Opened</th><th>Closed</th><th>Opening cash</th><th>Expected</th><th>Difference</th></tr></thead>
          <tbody>{list.map((row) => <tr key={row.id}>
            <td>{titles.get(row.user_id) ?? 'Staff'}</td>
            <td>{new Date(row.opened_at).toLocaleString()}</td>
            <td>{row.closed_at ? new Date(row.closed_at).toLocaleString() : <StatusPill value="Open" />}</td>
            <td>{formatWholeTzs(Number(row.opening_cash))}</td>
            <td>{row.expected_cash === null ? '—' : formatWholeTzs(Number(row.expected_cash))}</td>
            <td>{row.difference === null ? '—' : formatWholeTzs(Number(row.difference))}</td>
          </tr>)}</tbody>
        </table></div>
      )}
    </article>
  </>
}

type SummaryRow = { id: string; period: string; rooms: number; booked_turnover: number; collected: number; refunded: number; expenses: number; occupied_nights: number; declared_turnover: number | null }
type ReturnRow = { id: string; period: string; declared_turnover: number; status: string; submitted_at: string | null }

export function OwnerReportsPage({ lodgeId }: { lodgeId: string }) {
  const summaries = useQuery({
    queryKey: ['owner-summaries', lodgeId],
    queryFn: async () => {
      const { data, error } = await client().from('monthly_lodge_summaries')
        .select('id,period,rooms,booked_turnover,collected,refunded,expenses,occupied_nights,declared_turnover')
        .eq('lodge_id', lodgeId).order('period', { ascending: false }).limit(12)
      if (error) throw error
      return data as SummaryRow[]
    }
  })
  const returns = useQuery({
    queryKey: ['owner-returns', lodgeId],
    queryFn: async () => {
      const { data, error } = await client().from('returns')
        .select('id,period,declared_turnover,status,submitted_at')
        .eq('lodge_id', lodgeId).order('period', { ascending: false }).limit(24)
      if (error) throw error
      return data as ReturnRow[]
    }
  })
  const [submitting, setSubmitting] = useState(false)
  const summaryRows = summaries.data ?? []
  const returnRows = returns.data ?? []
  const loadError = summaries.error ?? returns.error
  return <>
    <div className="section-heading">
      <div><p className="eyebrow">Your lodge</p><h2>Reports and returns</h2></div>
      <button type="button" className="primary" onClick={() => setSubmitting(true)}><Send size={16} aria-hidden="true" /> Submit return</button>
    </div>
    {loadError && <p className="form-error" role="alert">{getSupabaseError(loadError)}</p>}
    <article className="panel">
      <div className="panel-head"><h3>Monthly summaries</h3><span className="access-note">Latest 12 months</span></div>
      {summaries.isPending ? <SkeletonTable columns={6} /> : summaryRows.length === 0 ? (
        <EmptyState title="No summaries yet" description="A monthly summary appears once the month has closed." />
      ) : (
        <div className="table-wrap"><table>
          <thead><tr><th>Month</th><th>Booked</th><th>Collected</th><th>Refunded</th><th>Expenses</th><th>Occupied nights</th></tr></thead>
          <tbody>{summaryRows.map((row) => <tr key={row.id}>
            <td>{new Date(`${row.period}T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</td>
            <td>{formatWholeTzs(Number(row.booked_turnover))}</td>
            <td>{formatWholeTzs(Number(row.collected))}</td>
            <td>{formatWholeTzs(Number(row.refunded))}</td>
            <td>{formatWholeTzs(Number(row.expenses))}</td>
            <td>{row.occupied_nights}</td>
          </tr>)}</tbody>
        </table></div>
      )}
    </article>
    <article className="panel">
      <div className="panel-head"><h3>Submitted returns</h3><FileText size={18} aria-hidden="true" /></div>
      {returns.isPending ? <SkeletonTable columns={4} /> : returnRows.length === 0 ? (
        <EmptyState title="No returns submitted" description="Submit a return with the declared turnover for the month." />
      ) : (
        <div className="table-wrap"><table>
          <thead><tr><th>Month</th><th>Declared turnover</th><th>Status</th><th>Submitted</th></tr></thead>
          <tbody>{returnRows.map((row) => <tr key={row.id}>
            <td>{new Date(`${row.period}T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</td>
            <td>{formatWholeTzs(Number(row.declared_turnover))}</td>
            <td><StatusPill value={row.status} /></td>
            <td>{row.submitted_at ? new Date(row.submitted_at).toLocaleString() : '—'}</td>
          </tr>)}</tbody>
        </table></div>
      )}
    </article>
    {submitting && <SubmitReturnDrawer lodgeId={lodgeId} onClose={() => setSubmitting(false)} />}
  </>
}

function SubmitReturnDrawer({ lodgeId, onClose }: { lodgeId: string; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7))
  const [turnover, setTurnover] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy || done) return
    setError(null)
    const period = /^\d{4}-\d{2}$/.test(month) ? `${month}-01` : null
    const amount = Number(turnover)
    if (!period) { setError('Choose the month for this return.'); return }
    if (!Number.isSafeInteger(amount) || amount < 0) { setError('Enter the declared turnover as a whole amount, zero or more.'); return }
    setBusy(true)
    try {
      // submit_return has no request id, so the form locks after one successful submission to prevent duplicates.
      const { error: rpcError } = await client().rpc('submit_return', { p_lodge: lodgeId, p_period: period, p_turnover: amount })
      if (rpcError) throw rpcError
      setDone(true)
      await queryClient.invalidateQueries({ queryKey: ['owner-returns', lodgeId] })
    } catch (requestError) {
      setError(getSupabaseError(requestError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer eyebrow="Monthly return" title={done ? 'Return submitted' : 'Submit return'} onClose={onClose} footer={done ? (
      <button type="button" className="primary" onClick={onClose}>Done</button>
    ) : (<>
      <button type="button" className="secondary" onClick={onClose}>Cancel</button>
      <SubmitButton busy={busy} form="return-form" className="primary" idle="Submit return" pending="Submitting…" />
    </>)}>
      {done ? <p className="drawer-note">Your return is with the authorities for review.</p> : <>
        <form id="return-form" className="form-grid" onSubmit={(event) => void submit(event)}>
          <TextField name="month" type="month" label="Month" value={month} disabled={busy} onChange={(event) => setMonth(event.target.value)} />
          <TextField name="turnover" type="number" inputMode="numeric" min={0} step={1} label="Declared turnover (TZS)" value={turnover} disabled={busy} onChange={(event) => setTurnover(event.target.value)} />
        </form>
        {error && <p className="form-error" role="alert">{error}</p>}
      </>}
    </Drawer>
  )
}

type LodgeProfile = { id: string; name: string; region: string; district: string; council: string; ward: string; tin: string; vrn: string | null; license_no: string; status: string }

export function OwnerSettingsPage({ lodgeId }: { lodgeId: string }) {
  const lodge = useQuery({
    queryKey: ['owner-lodge-profile', lodgeId],
    queryFn: async () => {
      const { data, error } = await client().from('lodges')
        .select('id,name,region,district,council,ward,tin,vrn,license_no,status').eq('id', lodgeId).single()
      if (error) throw error
      return data as LodgeProfile
    }
  })
  const profile = lodge.data
  const rows: [string, string | null | undefined][] = profile ? [
    ['Lodge name', profile.name], ['Status', profile.status], ['Region', profile.region], ['District', profile.district],
    ['Council', profile.council], ['Ward', profile.ward], ['TIN', profile.tin], ['VRN', profile.vrn], ['Licence number', profile.license_no]
  ] : []
  return <>
    <div className="section-heading"><div><p className="eyebrow">Your lodge</p><h2>Lodge settings</h2></div></div>
    {lodge.error && <p className="form-error" role="alert">{getSupabaseError(lodge.error)}</p>}
    <article className="panel">
      <div className="panel-head"><h3>Registered details</h3><span className="access-note">Changes are made by the registering authority</span></div>
      {lodge.isPending ? <SkeletonTable columns={2} /> : (
        <dl className="receipt-lines">
          {rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || '—'}</dd></div>)}
        </dl>
      )}
    </article>
    <p className="access-note"><BedDouble size={14} aria-hidden="true" /> Room capacity is managed on the Rooms page.</p>
  </>
}
