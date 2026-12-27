import { tr, useUiLanguage, uiError } from "../../lib/i18n"
import { useMemo, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarPlus, CircleSlash, DollarSign } from 'lucide-react'
import { getSupabaseError, supabase } from '../../lib/supabase'
import { Drawer } from '../../components/Drawer'
import { EmptyState } from '../../components/EmptyState'
import { SubmitButton, TextField } from '../../components/FormField'
import { Kpi } from '../../components/Kpi'
import { StatusPill } from '../../components/StatusPill'
import { SkeletonKpiRow, SkeletonTable } from '../../components/Skeleton'
import { formatWholeTzs } from '../../lib/payments'
import { normalizeGuestPhone, reservationWindowError } from '../../lib/reservations'
import { shortId } from '../../lib/format'

type ReservationRow = { id: string; room_id: string; check_in: string; expected_out: string; rate: number; status: string; created_at: string }
type ContactRow = { reservation_id: string; guest_name: string; phone: string | null }
type RoomOption = { id: string; number: string; room_type: string; rate: number; status: string }
type ShiftRow = { id: string; opened_at: string; closed_at: string | null; opening_cash: number; expected_cash: number | null; counted_cash: number | null; difference: number | null }

const requireSupabase = () => {
  if (!supabase) throw new Error('Supabase is not configured.')
  return supabase
}

/** Local value for a datetime-local input, shown in the browser's time zone. */
function toLocalInput(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function useReservationData(lodgeId: string) {
  const reservations = useQuery({
    queryKey: ['reception-reservations', lodgeId],
    queryFn: async () => {
      const { data, error } = await requireSupabase().from('reservations')
        .select('id,room_id,check_in,expected_out,rate,status,created_at')
        .eq('lodge_id', lodgeId).order('check_in', { ascending: true })
      if (error) throw error
      return data as ReservationRow[]
    }
  })
  const contacts = useQuery({
    queryKey: ['reception-reservation-contacts', lodgeId],
    enabled: (reservations.data ?? []).length > 0,
    queryFn: async () => {
      const { data, error } = await requireSupabase().from('reservation_contacts')
        .select('reservation_id,guest_name,phone').eq('lodge_id', lodgeId)
      if (error) throw error
      return data as ContactRow[]
    }
  })
  const rooms = useQuery({
    queryKey: ['reception-room-options', lodgeId],
    queryFn: async () => {
      const { data, error } = await requireSupabase().from('rooms')
        .select('id,number,room_type,rate,status').eq('lodge_id', lodgeId).order('number')
      if (error) throw error
      return data as RoomOption[]
    }
  })
  return { reservations, contacts, rooms }
}

export function ReservationsPage({ lodgeId }: { lodgeId: string }) {
  useUiLanguage()
  const { reservations, contacts, rooms } = useReservationData(lodgeId)
  const queryClient = useQueryClient()
  const [creating, setCreating] = useState(false)
  const [cancelId, setCancelId] = useState<string | null>(null)
  const [cancelError, setCancelError] = useState<string | null>(null)
  const [cancelBusy, setCancelBusy] = useState(false)

  const list = useMemo(() => reservations.data ?? [], [reservations.data])
  const contactByReservation = useMemo(() => new Map((contacts.data ?? []).map((contact) => [contact.reservation_id, contact])), [contacts.data])
  const roomById = useMemo(() => new Map((rooms.data ?? []).map((room) => [room.id, room])), [rooms.data])

  const now = Date.now()
  const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0)
  const todayEnd = new Date(todayStart); todayEnd.setDate(todayEnd.getDate() + 1)
  const confirmed = list.filter((row) => row.status === 'CONFIRMED')
  const upcoming = confirmed.filter((row) => new Date(row.expected_out).getTime() >= now)
  const arrivingToday = confirmed.filter((row) => {
    const arrival = new Date(row.check_in).getTime()
    return arrival >= todayStart.getTime() && arrival < todayEnd.getTime()
  })
  const cancelling = list.find((row) => row.id === cancelId) ?? null
  const loadError = reservations.error ?? contacts.error ?? rooms.error

  const confirmCancel = async () => {
    if (!cancelling) return
    setCancelBusy(true)
    setCancelError(null)
    try {
      const { error } = await requireSupabase().rpc('cancel_reservation', { p_reservation: cancelling.id })
      if (error) throw error
      await queryClient.invalidateQueries({ queryKey: ['reception-reservations', lodgeId] })
      setCancelId(null)
    } catch (requestError) {
      setCancelError(getSupabaseError(requestError))
    } finally {
      setCancelBusy(false)
    }
  }

  return <>
    <div className="section-heading">
      <div><h2>{tr("Reservations")}</h2></div>
      <button type="button" className="primary" onClick={() => setCreating(true)}><CalendarPlus size={16} aria-hidden="true" />{" " + tr("New reservation")}</button>
    </div>
    {loadError && <p className="form-error" role="alert">{uiError(getSupabaseError(loadError))}</p>}
    {reservations.isPending ? <SkeletonKpiRow count={3} /> : <div className="kpi-grid">
      <Kpi label={tr("Arriving today")} value={String(arrivingToday.length)} />
      <Kpi label={tr("Upcoming confirmed")} value={String(upcoming.length)} />
      <Kpi label={tr("Total on record")} value={String(list.length)} note="Confirmed, cancelled and expired" />
    </div>}
    <article className="panel">
      <div className="panel-head"><h3>{tr("Booked stays")}</h3><span className="access-note">{tr("Earliest arrival first")}</span></div>
      {reservations.isPending ? <SkeletonTable columns={7} /> : list.length === 0 ? (
        <EmptyState title={tr("No reservations yet")} />
      ) : (
        <div className="table-wrap"><table>
          <thead><tr><th>{tr("Guest")}</th><th>{tr("Room")}</th><th>{tr("Arrives")}</th><th>{tr("Leaves")}</th><th>{tr("Rate")}</th><th>{tr("Status")}</th><th><span className="sr-only">{tr("Action")}</span></th></tr></thead>
          <tbody>{list.map((row) => {
            const contact = contactByReservation.get(row.id)
            const room = roomById.get(row.room_id)
            return <tr key={row.id}>
              <td><b>{contact?.guest_name ?? tr("Guest record")}</b>{contact?.phone && <div className="access-note">{contact.phone}</div>}</td>
              <td>{room?.number ?? shortId(row.room_id)}</td>
              <td>{new Date(row.check_in).toLocaleString()}</td>
              <td>{new Date(row.expected_out).toLocaleString()}</td>
              <td>{formatWholeTzs(Number(row.rate))}</td>
              <td><StatusPill value={row.status} /></td>
              <td>{row.status === 'CONFIRMED' && <button type="button" className="secondary" onClick={() => { setCancelError(null); setCancelId(row.id) }}><CircleSlash size={16} aria-hidden="true" />{" " + tr("Cancel")}</button>}</td>
            </tr>
          })}</tbody>
        </table></div>
      )}
    </article>
    {creating && <NewReservationDrawer lodgeId={lodgeId} rooms={rooms.data ?? []} onClose={() => setCreating(false)} />}
    {cancelling && <Drawer eyebrow={tr("Reservation")} title={tr("Cancel this reservation?")} onClose={() => setCancelId(null)} footer={<>
      <button type="button" className="secondary" onClick={() => setCancelId(null)}>{tr("Keep reservation")}</button>
      <button type="button" className="danger" disabled={cancelBusy} onClick={() => void confirmCancel()}>{cancelBusy ? tr("Cancelling…") : tr("Cancel reservation")}</button>
    </>}>
      <p className="drawer-note">{contactByReservation.get(cancelling.id)?.guest_name ?? tr("This guest")}{" " + tr("is booked from") + " "}{new Date(cancelling.check_in).toLocaleString()}{" " + tr("to") + " "}{new Date(cancelling.expected_out).toLocaleString()}{tr(". Cancelling releases the room for those dates.")}</p>
      {cancelError && <p className="form-error" role="alert">{cancelError}</p>}
    </Drawer>}
  </>
}

function NewReservationDrawer({ lodgeId, rooms, onClose }: { lodgeId: string; rooms: RoomOption[]; onClose: () => void }) {
  useUiLanguage()
  const queryClient = useQueryClient()
  const bookable = rooms.filter((room) => room.status !== 'Maintenance')
  const [roomId, setRoomId] = useState(bookable[0]?.id ?? '')
  const [guestName, setGuestName] = useState('')
  const [phone, setPhone] = useState('')
  const [checkIn, setCheckIn] = useState(() => toLocalInput(new Date(Date.now() + 60 * 60 * 1000)))
  const [expectedOut, setExpectedOut] = useState(() => toLocalInput(new Date(Date.now() + 25 * 60 * 60 * 1000)))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  // Same request id for an unchanged retry, so a reservation that went through is not created twice.
  const [attempt, setAttempt] = useState<{ key: string; id: string } | null>(null)
  const roomRate = bookable.find((room) => room.id === roomId)?.rate ?? 0

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError(null)
    const name = guestName.trim()
    if (!name) { setError('Enter the guest name.'); return }
    const phoneResult = normalizeGuestPhone(phone)
    if (phoneResult.error) { setError(phoneResult.error); return }
    const windowError = reservationWindowError(new Date(checkIn), new Date(expectedOut), new Date())
    if (windowError) { setError(windowError); return }
    if (!roomId) { setError('Choose a room that is not under maintenance.'); return }

    const key = JSON.stringify([roomId, name, phoneResult.value, checkIn, expectedOut])
    const next = attempt?.key === key ? attempt : { key, id: crypto.randomUUID() }
    setAttempt(next)
    setBusy(true)
    try {
      const { error: rpcError } = await requireSupabase().rpc('create_reservation', {
        p_room: roomId,
        p_guest_name: name,
        p_guest_phone: phoneResult.value ?? '',
        p_check_in: new Date(checkIn).toISOString(),
        p_expected_out: new Date(expectedOut).toISOString(),
        p_request: next.id
      })
      if (rpcError) throw rpcError
      setAttempt(null)
      setDone(true)
      await queryClient.invalidateQueries({ queryKey: ['reception-reservations', lodgeId] })
      await queryClient.invalidateQueries({ queryKey: ['reception-reservation-contacts', lodgeId] })
    } catch (requestError) {
      setError(getSupabaseError(requestError))
    } finally {
      setBusy(false)
    }
  }

  const locked = attempt !== null || busy
  return (
    <Drawer eyebrow={tr("Reservations")} title={done ? tr("Reservation saved") : tr("New reservation")} onClose={onClose} footer={done ? (
      <button type="button" className="primary" onClick={onClose}>{tr("Done")}</button>
    ) : (<>
      <button type="button" className="secondary" onClick={onClose}>{tr("Cancel")}</button>
      <SubmitButton busy={busy} form="reservation-form" className="primary" idle={attempt ? tr("Retry reservation") : tr("Save reservation")} pending={tr("Saving…")} />
    </>)}>
      {done ? <p className="drawer-note">{tr("Reservation confirmed.")}</p> : <>
        <form id="reservation-form" className="form-grid" onSubmit={(event) => void submit(event)}>
          <div className="field">
            <label htmlFor="reservation-room">{tr("Room")}</label>
            <select id="reservation-room" name="room" value={roomId} disabled={locked} onChange={(event) => setRoomId(event.target.value)}>
              {bookable.map((room) => <option key={room.id} value={room.id}>{`${tr("Room")} ${room.number} · ${tr(room.room_type)}`}</option>)}
            </select>
          </div>
          <TextField name="guest" label={tr("Guest name")} value={guestName} disabled={locked} onChange={(event) => setGuestName(event.target.value)} />
          <TextField name="phone" label={tr("Guest mobile (optional)")} value={phone} disabled={locked} hint={tr("Tanzanian numbers like 0712 345 678 are saved as +255.")} onChange={(event) => setPhone(event.target.value)} />
          <TextField name="arrival" type="datetime-local" label={tr("Arrival")} value={checkIn} disabled={locked} onChange={(event) => setCheckIn(event.target.value)} />
          <TextField name="departure" type="datetime-local" label={tr("Departure")} value={expectedOut} disabled={locked} onChange={(event) => setExpectedOut(event.target.value)} />
        </form>
        {roomRate > 0 && <div className="drawer-total"><span>{tr("Nightly rate")}</span><strong>{formatWholeTzs(roomRate)}</strong></div>}
        {attempt && !busy && <p className="field-hint" role="status">{tr("This reservation is unconfirmed. Retrying sends the same reservation.")}</p>}
        {error && <p className="form-error" role="alert">{uiError(error)}</p>}
      </>}
    </Drawer>
  )
}

export function ShiftPage({ lodgeId }: { lodgeId: string }) {
  useUiLanguage()
  const queryClient = useQueryClient()
  const user = useQuery({
    queryKey: ['reception-user-id'],
    queryFn: async () => {
      const { data, error } = await requireSupabase().auth.getUser()
      if (error) throw error
      return data.user?.id ?? null
    }
  })
  const shifts = useQuery({
    queryKey: ['reception-shifts', lodgeId, user.data],
    enabled: Boolean(user.data),
    queryFn: async () => {
      const { data, error } = await requireSupabase().from('staff_shifts')
        .select('id,opened_at,closed_at,opening_cash,expected_cash,counted_cash,difference')
        .eq('lodge_id', lodgeId).eq('user_id', user.data as string)
        .order('opened_at', { ascending: false }).limit(20)
      if (error) throw error
      return data as ShiftRow[]
    }
  })
  const list = useMemo(() => shifts.data ?? [], [shifts.data])
  const open = list.find((row) => row.closed_at === null) ?? null
  const [openingCash, setOpeningCash] = useState('0')
  const [countedCash, setCountedCash] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [closeResult, setCloseResult] = useState<{ expected: number; counted: number; difference: number } | null>(null)
  const [openAttempt, setOpenAttempt] = useState<{ key: string; id: string } | null>(null)

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['reception-shifts', lodgeId] })

  const openShift = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError(null)
    const amount = Number(openingCash)
    if (!Number.isSafeInteger(amount) || amount < 0) { setError('Enter the cash in the drawer as a whole amount, zero or more.'); return }
    const key = String(amount)
    const next = openAttempt?.key === key ? openAttempt : { key, id: crypto.randomUUID() }
    setOpenAttempt(next)
    setBusy(true)
    try {
      const { error: rpcError } = await requireSupabase().rpc('open_staff_shift_v2', { p_lodge: lodgeId, p_opening_cash: amount, p_request: next.id })
      if (rpcError) throw rpcError
      setOpenAttempt(null)
      setCloseResult(null)
      await refresh()
    } catch (requestError) {
      setError(getSupabaseError(requestError))
    } finally {
      setBusy(false)
    }
  }

  const closeShift = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!open) return
    setError(null)
    const counted = Number(countedCash)
    if (!Number.isSafeInteger(counted) || counted < 0) { setError('Enter the counted cash as a whole amount, zero or more.'); return }
    setBusy(true)
    try {
      const { data, error: rpcError } = await requireSupabase().rpc('close_staff_shift', { p_shift: open.id, p_counted_cash: counted })
      if (rpcError) throw rpcError
      const row = (data as { expected_cash: number; counted_cash: number; difference: number }[])[0]
      setCloseResult({ expected: Number(row.expected_cash), counted: Number(row.counted_cash), difference: Number(row.difference) })
      setCountedCash('')
      await refresh()
    } catch (requestError) {
      setError(getSupabaseError(requestError))
    } finally {
      setBusy(false)
    }
  }

  const loadError = user.error ?? shifts.error
  return <>
    <div className="section-heading"><div><h2>{tr("Shift")}</h2></div></div>
    {loadError && <p className="form-error" role="alert">{uiError(getSupabaseError(loadError))}</p>}
    {shifts.isPending && user.data ? <SkeletonKpiRow count={2} /> : <div className="kpi-grid">
      <Kpi label={tr("Shift status")} value={open ? 'Open' : 'Closed'} tone={open ? 'positive' : 'neutral'} />
      <Kpi label={tr("Opening cash")} value={formatWholeTzs(Number(open?.opening_cash ?? 0))} note={open ? `${tr("Opened")} ${new Date(open.opened_at).toLocaleString()}` : 'No shift is open'} />
    </div>}

    {!open && <article className="panel">
      <div className="panel-head"><h3>{tr("Open a shift")}</h3><DollarSign size={18} aria-hidden="true" /></div>
      <form className="form-grid" onSubmit={(event) => void openShift(event)}>
        <TextField name="opening" type="number" inputMode="numeric" min={0} step={1} label={tr("Cash in the drawer (TZS)")} value={openingCash} disabled={busy || openAttempt !== null} onChange={(event) => setOpeningCash(event.target.value)} hint={tr("Count the notes and coins before you start taking payments.")} />
        <SubmitButton busy={busy} idle={openAttempt ? tr("Retry opening shift") : tr("Open shift")} pending={tr("Opening…")} className="primary" />
      </form>
    </article>}

    {open && <article className="panel">
      <div className="panel-head"><h3>{tr("Close your shift")}</h3></div>
      <form className="form-grid" onSubmit={(event) => void closeShift(event)}>
        <TextField name="counted" type="number" inputMode="numeric" min={0} step={1} label={tr("Counted cash now (TZS)")} value={countedCash} disabled={busy} onChange={(event) => setCountedCash(event.target.value)} hint={tr("Count everything in the drawer, including the opening cash.")} />
        <SubmitButton busy={busy} idle={tr("Close shift")} pending={tr("Closing…")} className="primary" />
      </form>
    </article>}

    {closeResult && <article className="panel" role="status">
      <div className="panel-head"><h3>{tr("Shift closed")}</h3><StatusPill value={closeResult.difference === 0 ? 'Balanced' : closeResult.difference > 0 ? 'Over' : 'Short'} /></div>
      <dl className="receipt-lines">
        <div><dt>{tr("Expected cash")}</dt><dd>{formatWholeTzs(closeResult.expected)}</dd></div>
        <div><dt>{tr("Counted cash")}</dt><dd>{formatWholeTzs(closeResult.counted)}</dd></div>
        <div><dt>{tr("Difference")}</dt><dd>{formatWholeTzs(closeResult.difference)}</dd></div>
      </dl>
    </article>}

    {error && <p className="form-error" role="alert">{uiError(error)}</p>}

    <article className="panel">
      <div className="panel-head"><h3>{tr("Recent shifts")}</h3><span className="access-note">{tr("Your last 20 shifts")}</span></div>
      {shifts.isPending && user.data ? <SkeletonTable columns={5} /> : list.length === 0 ? (
        <EmptyState title={tr("No shifts yet")} />
      ) : (
        <div className="table-wrap"><table>
          <thead><tr><th>{tr("Opened")}</th><th>{tr("Closed")}</th><th>{tr("Opening cash")}</th><th>{tr("Expected")}</th><th>{tr("Difference")}</th></tr></thead>
          <tbody>{list.map((row) => <tr key={row.id}>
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
