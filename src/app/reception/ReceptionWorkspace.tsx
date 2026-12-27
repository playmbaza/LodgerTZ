import { tr, useUiLanguage, localizeCountry, uiError } from "../../lib/i18n"
import { useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { BedDouble, Trash2, UserPlus, ReceiptText, WalletCards, DollarSign, ClipboardCheck, Printer } from 'lucide-react'
import { Drawer } from '../../components/Drawer'
import { TextField, SelectField, SubmitButton } from '../../components/FormField'
import { CompanionFields } from '../../components/CompanionFields'
import { cleanCompanion, companionError } from '../../lib/companion'
import { Kpi } from '../../components/Kpi'
import { StatusPill } from '../../components/StatusPill'
import { EmptyState } from '../../components/EmptyState'
import { SkeletonCard, SkeletonTable } from '../../components/Skeleton'
import { formatTZS } from '../../lib/money'
import { getSupabaseError, supabase } from '../../lib/supabase'
import { generateGuestAccessCode, guestAccessToUUID } from '../../lib/guestCode'
import { countryCodeOptions } from '../../lib/countries'
import type { Database } from '../../types/database'

type Room = Database['public']['Tables']['rooms']['Row']

const PAYMENT_METHODS = ['Cash', 'M-Pesa', 'Mixx by Yas', 'Airtel Money', 'HaloPesa', 'Bank transfer', 'Card'] as const
const ID_TYPES = ['NIDA', 'Voter ID', 'Passport', 'Driving License'] as const

/** Normalise a Tanzanian local number to E.164; leave international numbers as-is. */
function normalizePhone(raw: string): string {
  const compact = raw.replace(/[\s()-]/g, '')
  if (/^0[67]\d{8}$/.test(compact)) return '+255' + compact.slice(1)
  if (/^255[67]\d{8}$/.test(compact)) return '+' + compact
  return compact
}

function CountryCodeSelect({ name, label, required }: { name: string; label: string; required?: boolean }) {
  useUiLanguage()
  return (
    <div className="field">
      <label>{label}</label>
      <select name={name} defaultValue="" required={required}>
        <option value="" disabled>{tr("Select country")}</option>
        {countryCodeOptions.map((o) => <option key={o.code} value={o.code}>{localizeCountry(o.code,o.name)}</option>)}
      </select>
    </div>
  )
}

type GuestCard = {
  full_name: string; phone: string; id_type: string; id_number: string
  citizenship_iso: string; residence_iso: string
  region: string; district: string; council: string; ward: string
  email: string; guardian_contact: string; relationship: string; gender?: string; foreigner?: boolean; purpose?: string
}

function emptyGuest(isPrimary: boolean): GuestCard {
  return {
    full_name: '', phone: '', id_type: 'NIDA', id_number: '',
    citizenship_iso: isPrimary ? 'TZ' : '', residence_iso: isPrimary ? 'TZ' : '',
    gender: '', foreigner: false, purpose: '',
    region: '', district: '', council: '', ward: '',
    email: '', guardian_contact: '', relationship: isPrimary ? '' : ''
  }
}

/* ----------------------------- Dashboard ----------------------------- */

type DashboardData = {
  rooms: number; available: number; occupied: number; cleaning: number
  maintenance: number; reserved: number; active_stays: number; current_guests: number
  arrivals_today: number; departures_today: number; booked_revenue_today: number
  payments_collected_today: number; outstanding_balances: number
  shift: { id: string; opening_cash: number; opened_at: string; closed_at: string | null } | null
}

export function ReceptionDashboard({ lodgeId }: { lodgeId: string }) {
  useUiLanguage()
  const navigate = useNavigate()
  const query = useQuery({
    queryKey: ['reception-dashboard', lodgeId],
    enabled: Boolean(supabase && lodgeId),
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase.rpc('get_reception_dashboard', {})
      if (error) throw error
      return data as DashboardData
    }
  })
  if (query.error) return <p className="form-error" role="alert">{uiError(getSupabaseError(query.error))}</p>
  if (query.isPending || !query.data) return <SkeletonCard lines={6} />
  const d = query.data
  const actions: { label: string; to: string; icon: typeof BedDouble }[] = [
    { label: 'Check in', to: '/reception/rooms', icon: BedDouble },
    { label: 'Guest register', to: '/reception/ledger', icon: ClipboardCheck },
    { label: 'Reservations', to: '/reception/reservations', icon: ClipboardCheck },
    { label: 'Collect payment', to: '/reception/payments', icon: WalletCards },
    { label: 'Receipts', to: '/reception/receipts', icon: ReceiptText },
    { label: 'Open / close shift', to: '/reception/shift', icon: DollarSign }
  ]
  return (
    <>
      <div className="kpi-grid">
        <Kpi label={tr("Total rooms")} value={String(d.rooms)} />
        <Kpi label={tr("Available")} value={String(d.available)} tone="positive" />
        <Kpi label={tr("Occupied")} value={String(d.occupied)} />
        <Kpi label={tr("Reserved")} value={String(d.reserved)} />
        <Kpi label={tr("Needs cleaning")} value={String(d.cleaning)} tone="warning" />
        <Kpi label={tr("Maintenance")} value={String(d.maintenance)} tone="negative" />
        <Kpi label={tr("Active stays")} value={String(d.active_stays)} />
        <Kpi label={tr("Guests in house")} value={String(d.current_guests)} />
        <Kpi label={tr("Arrivals today")} value={String(d.arrivals_today)} />
        <Kpi label={tr("Departures today")} value={String(d.departures_today)} />
        <Kpi label={tr("Booked revenue today")} value={formatTZS(d.booked_revenue_today * 100)} />
        <Kpi label={tr("Collected today")} value={formatTZS(d.payments_collected_today * 100)} tone="positive" />
        <Kpi label={tr("Outstanding balances")} value={formatTZS(d.outstanding_balances * 100)} tone="warning" />
        <Kpi label={tr("Shift")} value={d.shift ? (d.shift.closed_at ? 'Closed' : 'Open') : 'Not opened'} tone={d.shift && !d.shift.closed_at ? 'positive' : 'neutral'} />
      </div>
      <article className="panel">
        <div className="panel-head"><h2>{tr("Quick actions")}</h2><span className="access-note">{tr("Every action runs against the live backend")}</span></div>
        <div className="quick-actions">
          {actions.map((a) => (
            <button key={a.to} className="quick-action" type="button" onClick={() => navigate(a.to)}>
              <a.icon size={18} /><span>{tr(a.label)}</span>
            </button>
          ))}
        </div>
        <p className="field-hint">{tr("Booked revenue excludes payment status; collected payments are tracked separately.")}</p>
      </article>
    </>
  )
}

/* ----------------------------- Rooms board ----------------------------- */

export function ReceptionRoomsPage({ lodgeId }: { lodgeId: string }) {
  useUiLanguage()
  const queryClient = useQueryClient()
  const [checkInRoom, setCheckInRoom] = useState<Room | null>(null)
  const [guestsRoom, setGuestsRoom] = useState<{ room: Room; stayId: string } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const roomsQuery = useQuery({
    queryKey: ['reception-rooms', lodgeId],
    enabled: Boolean(supabase && lodgeId),
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error: e } = await supabase.from('rooms')
        .select('id,lodge_id,number,room_type,rate,status,max_occupancy,additional_guest_charge')
        .eq('lodge_id', lodgeId).order('number')
      if (e) throw e
      return data as Room[]
    }
  })
  const staysQuery = useQuery({
    queryKey: ['reception-stays', lodgeId],
    enabled: Boolean(supabase && lodgeId),
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error: e } = await supabase.from('stays')
        .select('id,lodge_id,room_id,guest_id,check_in,expected_out,check_out,rate,nights')
        .eq('lodge_id', lodgeId).order('check_in', { ascending: false })
      if (e) throw e
      return data
    }
  })
  const activeStayIds = useMemo(
    () => (staysQuery.data ?? []).filter((s) => !s.check_out).map((s) => s.id),
    [staysQuery.data]
  )
  const guestCounts = useQuery({
    queryKey: ['reception-stay-guest-counts', activeStayIds],
    enabled: Boolean(supabase && activeStayIds.length > 0),
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error: e } = await supabase.from('stay_guests')
        .select('stay_id,guest_id,is_primary')
        .in('stay_id', activeStayIds)
        .is('checked_out_at', null)
      if (e) throw e
      const map = new Map<string, { count: number; primaryGuestId: string | null }>()
      for (const row of data ?? []) {
        const entry = map.get(row.stay_id) ?? { count: 0, primaryGuestId: null }
        entry.count += 1
        if (row.is_primary) entry.primaryGuestId = row.guest_id
        map.set(row.stay_id, entry)
      }
      return map
    }
  })
  const primaryGuestIds = [...(guestCounts.data?.values() ?? [])].map((v) => v.primaryGuestId).filter(Boolean) as string[]
  const guestsQuery = useQuery({
    queryKey: ['reception-primary-guests', primaryGuestIds],
    enabled: Boolean(supabase && primaryGuestIds.length > 0),
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error: e } = await supabase.from('guests').select('id,full_name').in('id', primaryGuestIds)
      if (e) throw e
      return new Map((data ?? []).map((g) => [g.id, g.full_name]))
    }
  })

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['reception-rooms', lodgeId] }),
      queryClient.invalidateQueries({ queryKey: ['reception-stays', lodgeId] }),
      queryClient.invalidateQueries({ queryKey: ['reception-stay-guest-counts'] }),
      queryClient.invalidateQueries({ queryKey: ['reception-dashboard', lodgeId] }),
      queryClient.invalidateQueries({ queryKey: ['reception-payment-collection', lodgeId] })
    ])
  }

  const act = async (room: Room, stayId?: string) => {
    if (!supabase) return
    setError(null)
    try {
      if (stayId) {
        await supabase.rpc('check_out', { p_stay: stayId })
      } else if (room.status === 'Needs Cleaning') {
        await supabase.rpc('mark_clean', { p_room: room.id })
      } else if (room.status === 'Available') {
        setCheckInRoom(room)
        return
      } else {
        setError("No action available for this room.")
        return
      }
      await invalidate()
    } catch (e) {
      setError(getSupabaseError(e))
    }
  }

  const loadError = roomsQuery.error ?? staysQuery.error
  return (
    <>
      <div className="section-heading"><div><h2>{tr("Room board")}</h2></div></div>
      {error && <p className="form-error" role="alert">{uiError(error)}</p>}
      {loadError && <p className="form-error" role="alert">{uiError(getSupabaseError(loadError))}</p>}
      {roomsQuery.isPending || staysQuery.isPending ? <SkeletonCard lines={4} /> : (
        <div className="room-grid">
          {(roomsQuery.data ?? []).map((room) => {
            const stay = (staysQuery.data ?? []).find((s) => s.room_id === room.id && !s.check_out)
            const counts = stay ? guestCounts.data?.get(stay.id) : undefined
            const primaryName = counts?.primaryGuestId ? guestsQuery.data?.get(counts.primaryGuestId) : undefined
            return (
              <article className="room-card" key={room.id}>
                <div className="room-card-head"><span>{room.number}</span><StatusPill value={room.status} /></div>
                <p>{tr(room.room_type)}</p>
                <strong>{formatTZS(Number(room.rate) * 100)}</strong><small>{tr("per night · max") + " "}{room.max_occupancy}</small>
                {stay && <>
                  <small>{tr("Guests:") + " "}{counts?.count ?? 1} / {room.max_occupancy}{primaryName ? ` · ${primaryName}` : ''}</small>
                  <small>{tr("In") + " "}{new Date(stay.check_in).toLocaleDateString()} → {new Date(stay.expected_out).toLocaleDateString()}</small>
                </>}
                <div className="room-actions">
                  {stay ? (
                    <>
                      <button type="button" className="secondary" onClick={() => setGuestsRoom({ room, stayId: stay.id })}>{tr("Guests")}</button>
                      <button type="button" disabled={guestCounts.isPending} onClick={() => void act(room, stay.id)}>{tr("Check out")}</button>
                    </>
                  ) : room.status === 'Needs Cleaning' ? (
                    <button type="button" onClick={() => void act(room)}>{tr("Mark clean")}</button>
                  ) : room.status === 'Available' ? (
                    <button type="button" onClick={() => void act(room)}>{tr("Check in")}</button>
                  ) : (
                    <button type="button" disabled>{tr("Unavailable")}</button>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}
      {checkInRoom && (
        <MultiGuestCheckInDrawer
          room={checkInRoom}
          onClose={() => setCheckInRoom(null)}
          onComplete={async () => { setCheckInRoom(null); await invalidate() }}
        />
      )}
      {guestsRoom && (
        <StayGuestsDrawer
          room={guestsRoom.room}
          stayId={guestsRoom.stayId}
          onClose={() => setGuestsRoom(null)}
          onComplete={async () => { setGuestsRoom(null); await invalidate() }}
        />
      )}
    </>
  )
}

/* ----------------------- Multi-guest check-in ----------------------- */

export function MultiGuestCheckInDrawer({ room, onClose, onComplete }: {
  room: Room; onClose: () => void; onComplete: () => Promise<void>
}) {
  useUiLanguage()
  const checkInRequestId = useRef(crypto.randomUUID())
  const accessCode=useRef(generateGuestAccessCode())
  const [guestReference,setGuestReference]=useState('')
  const [copied,setCopied]=useState(false)
  const paymentRequestId = useRef(crypto.randomUUID())
  const [nights, setNights] = useState(1)
  const [guests, setGuests] = useState<GuestCard[]>([emptyGuest(true)])
  const [amount, setAmount] = useState(0)
  const [method, setMethod] = useState<string>('Cash')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const capacity = room.max_occupancy
  const remaining = capacity - guests.length
  const booked = Number(room.rate) * nights + Number(room.additional_guest_charge) * Math.max(guests.length - 1, 0) * nights

  const update = (idx: number, patch: Partial<GuestCard>) =>
    setGuests((prev) => prev.map((g, i) => (i === idx ? { ...g, ...patch } : g)))
  const addGuest = () => {
    if (guests.length >= capacity) { setError(`${tr("Capacity")}: ${capacity}.`); return }
    setError(null)
    setGuests((prev) => [...prev, emptyGuest(false)])
  }
  const removeGuest = (idx: number) => {
    if (idx === 0) return
    setGuests((prev) => prev.filter((_, i) => i !== idx))
  }

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase) { setError('Supabase is not configured.'); return }
    setError(null)
    if (guests.length < 1 || guests.length > capacity) {
      setError(`${tr("Guests")}: 1–${capacity}.`)
      return
    }
    if (!Number.isInteger(nights) || nights < 1 || nights > 365) {
      setError('Nights must be between 1 and 365.')
      return
    }
    const primary = guests[0]
    const guest = {
      ...primary,
      full_name: primary.full_name.trim(),
      id_number: primary.id_number.trim(),
      citizenship_iso: primary.foreigner ? primary.citizenship_iso : 'TZ',
      id_type: primary.foreigner ? 'Passport' : primary.id_type,
      phone: normalizePhone(primary.phone),
      email: primary.email.trim(),
      purpose: primary.foreigner ? primary.purpose?.trim() ?? '' : ''
    }
    if (!guest.full_name || !guest.id_number) { setError('Guest name and ID number are required.'); return }
    if (!/^\+[1-9]\d{6,14}$/.test(guest.phone)) { setError('Enter a valid mobile number with country code.'); return }
    if (!guest.citizenship_iso || !guest.residence_iso || (guest.foreigner && !guest.purpose)) {
      setError('Select the required countries and visit purpose.'); return
    }
    const companions = guests.slice(1).map(g => cleanCompanion({ ...g, gender: g.gender ?? '' }))
    for (const companion of companions) {
      const issue = companionError(companion)
      if (issue) { setError(issue); return }
    }
    const payload = [guest, ...companions.map(g => ({ ...g, simple_companion: true }))]
    if (!Number.isSafeInteger(amount) || amount < 0) { setError('Enter a valid whole-TZS amount.'); return }
    if (amount > 0 && !method) { setError('Choose a payment method.'); return }

    setBusy(true)
    try {
      const { data, error: rpcError } = await supabase.rpc('check_in_multi_guest_v2', {
        p_guest_code: await guestAccessToUUID(accessCode.current),
        p_room: room.id,
        p_nights: nights,
        p_guests: payload as unknown as Database['public']['Functions']['check_in_multi_guest']['Args']['p_guests'],
        p_amount: amount,
        p_method: amount > 0 ? method : null,
        p_checkin_request: checkInRequestId.current,
        p_payment_request: amount > 0 ? paymentRequestId.current : null
      })
      if (rpcError) throw rpcError
      if (!data?.[0]?.stay_id) throw new Error('Check-in did not return a stay.')
      if (amount > 0 && !data[0].payment_id) throw new Error('Check-in did not return a payment.')
      if(!data[0].guest_reference)throw new Error('Check-in did not return a guest ID.')
      setGuestReference(data[0].guest_reference)
    } catch (e) {
      setError(getSupabaseError(e))
    } finally {
      setBusy(false)
    }
  }

  if(guestReference)return <Drawer title={tr("Guest checked in")} onClose={()=>void onComplete()} footer={<button className="primary" onClick={()=>void onComplete()}>{tr("Done")}</button>}>
    <div className="guest-id-box"><span>{tr("Guest ID")}</span><code>{guestReference}</code><span>{tr("Private access code")}</span><code>{accessCode.current}</code>
      <p className="muted-text">{tr("Share both with the guest privately.")}</p>
      <button className="secondary" onClick={()=>void navigator.clipboard.writeText(tr('Guest ID')+': '+guestReference+' / '+tr('Private access code')+': '+accessCode.current).then(()=>setCopied(true)).catch(()=>setError('Copy the credentials manually.'))}>{copied?tr("Copied"):tr("Copy both")}</button>
      {error&&<p className="form-error">{uiError(error)}</p>}
    </div>
  </Drawer>

  return (
    <Drawer
      eyebrow={`${tr("Room")} ${room.number} · ${tr(room.room_type)} · ${formatTZS(Number(room.rate) * 100)}/${tr("night")}`}
      title={tr("Check in")}
      onClose={onClose}
      footer={<>
        <button type="button" className="secondary" onClick={onClose}>{tr("Cancel")}</button>
        <SubmitButton busy={busy} form="multicheckin-form" className="primary" idle={tr("Confirm check-in")} pending={tr("Saving…")} />
      </>}
    >
      <form id="multicheckin-form" onSubmit={(e) => void submit(e)}>
        <div className="form-grid">
          <TextField type="number" min={1} max={365} label={tr("Number of nights")} value={nights}
            onChange={(e) => setNights(Number(e.target.value))} />
          <SelectField name="method" label={tr("Payment method")} options={[...PAYMENT_METHODS]} value={method}
            onChange={(e) => setMethod(e.target.value)} />
          <TextField type="number" min={0} step={1} label={tr("Amount paid now (TZS)")} value={amount}
            onChange={(e) => setAmount(Number(e.target.value))} />
        </div>

        {guests.map((g, idx) => (
          <fieldset className="guest-card" key={idx}>
            <legend>{idx === 0 ? tr("Primary guest") : `${tr("Accompanying guest")} ${idx}`}</legend>
            {idx > 0 && <button type="button" className="icon-button ghost" aria-label={tr("Remove guest")} onClick={() => removeGuest(idx)}><Trash2 size={16} /></button>}
            <div className="form-grid">
              {idx > 0 ? <CompanionFields value={{ ...g, gender: g.gender ?? '' }} onChange={v => update(idx,v)}/> : <>
                <TextField label={tr("Full name")} required maxLength={200} value={g.full_name} onChange={e => update(idx,{full_name:e.target.value})}/>
                <TextField type="tel" label={tr("Mobile number")} required maxLength={25} placeholder="+255…" value={g.phone} onChange={e => update(idx,{phone:e.target.value})}/>
                <label className="guest-toggle"><input type="checkbox" checked={Boolean(g.foreigner)} onChange={e => {
                  const foreigner=e.target.checked
                  update(idx,{foreigner,citizenship_iso:foreigner?'':'TZ',residence_iso:foreigner?'':'TZ',id_type:foreigner?'Passport':'NIDA',id_number:'',purpose:'',region:'',district:'',council:'',ward:''})
                }}/>{tr("Foreigner (non-Tanzanian)")}</label>
                {g.foreigner ? <>
                  <label>{tr("Country of origin")}<select value={g.citizenship_iso} required onChange={e=>update(idx,{citizenship_iso:e.target.value,residence_iso:e.target.value,region:'',district:'',council:'',ward:''})}>
                    <option value="" disabled>{tr("Select country")}</option>{countryCodeOptions.filter(o=>o.code!=='TZ').map(o=><option key={o.code} value={o.code}>{localizeCountry(o.code,o.name)}</option>)}
                  </select></label>
                  <TextField label={tr("Passport number")} required maxLength={100} value={g.id_number} onChange={e=>update(idx,{id_number:e.target.value})}/>
                  <TextField label={tr("Purpose of visit")} required maxLength={200} value={g.purpose??''} onChange={e=>update(idx,{purpose:e.target.value})}/>
                </>:<>
                  <SelectField label={tr("ID type")} options={[...ID_TYPES]} value={g.id_type} onChange={e=>update(idx,{id_type:e.target.value})}/>
                  <TextField label={tr("ID number")} required maxLength={100} value={g.id_number} onChange={e=>update(idx,{id_number:e.target.value})}/>
                </>}
                <label>{tr("Country of residence")}<select value={g.residence_iso} required onChange={e=>update(idx,{residence_iso:e.target.value,region:'',district:'',council:'',ward:''})}>
                  <option value="" disabled>{tr("Select country")}</option>{countryCodeOptions.map(o=><option key={o.code} value={o.code}>{localizeCountry(o.code,o.name)}</option>)}
                </select></label>
                {g.residence_iso==='TZ'&&<>
                  <TextField label={tr("Region")} required value={g.region} onChange={e=>update(idx,{region:e.target.value})}/>
                  <TextField label={tr("District")} required value={g.district} onChange={e=>update(idx,{district:e.target.value})}/>
                  <TextField label={tr("Council")} required value={g.council} onChange={e=>update(idx,{council:e.target.value})}/>
                  <TextField label={tr("Ward")} value={g.ward} onChange={e=>update(idx,{ward:e.target.value})}/>
                </>}
                <TextField type="email" label={tr("Email (optional)")} value={g.email} onChange={e=>update(idx,{email:e.target.value})}/>
              </>}
            </div>
          </fieldset>
        ))}

        <button type="button" className="secondary add-guest" onClick={addGuest} disabled={remaining <= 0}>
          <UserPlus size={16} /><span>{tr("Add accompanying guest")}</span>
        </button>
        <div className="drawer-total">
          <span>{tr("Guests:") + " "}{guests.length} / {capacity}{" " + tr("· Booked value")}</span>
          <strong>{formatTZS(booked * 100)}</strong>
        </div>
        {error && <p className="form-error" role="alert">{uiError(error)}</p>}
      </form>
    </Drawer>
  )
}

/* ----------------------- Stay guests manager ----------------------- */

type StayGuest = {
  stay_guest_id: string; guest_id: string; full_name: string; phone: string | null
  email: string | null; citizenship: string | null; gender?: string | null; id_type: string | null; id_number: string | null
  is_primary: boolean; relationship: string | null; checked_in_at: string; checked_out_at: string | null
}

export function StayGuestsDrawer({ room, stayId, onClose, onComplete }: {
  room: Room; stayId: string; onClose: () => void; onComplete: () => Promise<void>
}) {
  useUiLanguage()
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const addRequestId = useRef(crypto.randomUUID())

  const guestsQuery = useQuery({
    queryKey: ['stay-guests', stayId],
    enabled: Boolean(supabase && stayId),
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error: e } = await supabase.rpc('get_stay_guests', { p_stay: stayId })
      if (e) throw e
      return (data ?? []) as StayGuest[]
    }
  })

  const refresh = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ['stay-guests', stayId] }),
    queryClient.invalidateQueries({ queryKey: ['reception-stay-guest-counts'] })
  ])

  const addGuest = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase) { setError('Supabase is not configured.'); return }
    setError(null)
    const form = new FormData(event.currentTarget)
    const guest: GuestCard = {
      full_name: String(form.get('full_name') ?? '').trim(),
      phone: normalizePhone(String(form.get('phone') ?? '')),
      id_type: String(form.get('id_type') ?? 'NIDA'),
      id_number: String(form.get('id_number') ?? '').trim(),
      citizenship_iso: String(form.get('citizenship_iso') ?? ''),
      residence_iso: String(form.get('residence_iso') ?? ''),
      region: String(form.get('region') ?? ''),
      district: String(form.get('district') ?? ''),
      council: String(form.get('council') ?? ''),
      ward: String(form.get('ward') ?? ''),
      email: String(form.get('email') ?? '').trim(),
      guardian_contact: String(form.get('guardian_contact') ?? '').trim(),
      relationship: String(form.get('relationship') ?? '').trim()
    }
    const contact = guest.phone || guest.guardian_contact
    if (!guest.full_name || !guest.id_number) { setError('Full name and ID number are required.'); return }
    if (!contact || !/^\+[1-9][0-9]{6,14}$/.test(contact)) { setError('A valid mobile number or guardian contact is required.'); return }
    if (!guest.citizenship_iso || !guest.residence_iso) { setError('Citizenship and country of residence are required.'); return }
    setBusy(true)
    try {
      const { error: e } = await supabase.rpc('add_guest_to_stay', {
        p_stay: stayId,
        p_guest: guest as unknown as Database['public']['Functions']['add_guest_to_stay']['Args']['p_guest'],
        p_request: addRequestId.current
      })
      if (e) throw e
      addRequestId.current = crypto.randomUUID()
      event.currentTarget.reset()
      await refresh()
    } catch (e2) {
      setError(getSupabaseError(e2))
    } finally {
      setBusy(false)
    }
  }

  const checkoutOne = async (stayGuestId: string) => {
    if (!supabase) return
    setError(null)
    setBusy(true)
    try {
      const { error: e } = await supabase.rpc('checkout_guest', { p_stay_guest: stayGuestId })
      if (e) throw e
      await refresh()
    } catch (e2) {
      setError(getSupabaseError(e2))
    } finally {
      setBusy(false)
    }
  }

  const makePrimary = async (guestId: string) => {
    if (!supabase) return
    setError(null)
    setBusy(true)
    try {
      const { error: e } = await supabase.rpc('reassign_primary_guest', { p_stay: stayId, p_new_guest_id: guestId })
      if (e) throw e
      await refresh()
    } catch (e2) {
      setError(getSupabaseError(e2))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer eyebrow={`${tr("Room")} ${room.number}`} title={tr("Stay guests")} onClose={onClose}
      footer={<button type="button" className="secondary" onClick={() => void onComplete()}>{tr("Done")}</button>}>
      {error && <p className="form-error" role="alert">{uiError(error)}</p>}
      {guestsQuery.error && <p className="form-error" role="alert">{uiError(getSupabaseError(guestsQuery.error))}</p>}
      {guestsQuery.isPending ? <SkeletonCard lines={3} /> : (guestsQuery.data ?? []).length === 0 ? (
        <EmptyState title={tr("No guests")} />
      ) : (
        <ul className="stay-guest-list">
          {(guestsQuery.data ?? []).map((g) => (
            <li key={g.stay_guest_id} className={g.checked_out_at ? 'is-closed' : ''}>
              <div><b>{g.full_name}</b>{g.is_primary && <span className="status-pill" data-tone="positive">{tr("Primary")}</span>}{g.checked_out_at && <span className="status-pill" data-tone="neutral">{tr("Checked out")}</span>}
                <small>{[g.citizenship,tr(g.gender),g.id_type&&g.id_number?`${tr(g.id_type)} ${g.id_number}`:null,tr(g.relationship)].filter(Boolean).join(' · ')}</small>
                <small>{g.phone ?? tr("No phone")}{g.email ? ` · ${g.email}` : ''}</small>
                <small>{tr("In") + " "}{new Date(g.checked_in_at).toLocaleString()}{g.checked_out_at ? ` → out ${new Date(g.checked_out_at).toLocaleString()}` : ''}</small>
              </div>
              {!g.checked_out_at && (
                <div className="stay-guest-actions">
                  {!g.is_primary && <button type="button" className="secondary" disabled={busy} onClick={() => void makePrimary(g.guest_id)}>{tr("Make primary")}</button>}
                  <button type="button" disabled={busy} onClick={() => void checkoutOne(g.stay_guest_id)}>{tr("Check out")}</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <fieldset className="guest-card"><legend>{tr("Add accompanying guest")}</legend>
        <form className="form-grid" onSubmit={(e) => void addGuest(e)}>
          <TextField name="full_name" label={tr("Full name")} required />
          <TextField name="phone" type="tel" label={tr("Mobile number")} required placeholder="+255 …" />
          <SelectField name="id_type" label={tr("ID type")} options={[...ID_TYPES]} />
          <TextField name="id_number" label={tr("ID number")} required />
          <CountryCodeSelect name="citizenship_iso" label={tr("Citizenship")} required />
          <CountryCodeSelect name="residence_iso" label={tr("Country of residence")} required />
          <TextField name="email" type="email" label={tr("Email (optional)")} />
          <TextField name="relationship" label={tr("Relationship to primary")} placeholder={tr("e.g. Spouse")} />
          <TextField name="guardian_contact" type="tel" label={tr("Guardian contact (optional)")} placeholder="+255 …" />
          <SubmitButton busy={busy} className="primary" idle={tr("Add guest")} pending={tr("Adding…")} />
        </form>
      </fieldset>
    </Drawer>
  )
}

/* --------------------------- Guest register --------------------------- */

type GuestRow = {
  id: string; full_name: string; phone: string | null; citizenship: string | null
  residence_country: string | null; id_type: string | null; id_number: string | null
  stay_id: string | null; room_number: string | null; is_primary: boolean
  is_active: boolean; created_at: string
}

export function GuestRegisterPage({ lodgeId }: { lodgeId: string }) {
  useUiLanguage()
  const [query, setQuery] = useState('')
  const [activeOnly, setActiveOnly] = useState<string>('')
  const [page, setPage] = useState(0)
  const pageSize = 25
  const filters = useMemo(() => ({ active: activeOnly || null }), [activeOnly])
  const guestsQuery = useQuery({
    queryKey: ['guest-register', lodgeId, query, activeOnly, page],
    enabled: Boolean(supabase && lodgeId),
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error: e } = await supabase.rpc('search_guests', {
        p_query: query.trim() || null,
        p_filters: filters as unknown as Database['public']['Functions']['search_guests']['Args']['p_filters'],
        p_limit: pageSize,
        p_offset: page * pageSize
      })
      if (e) throw e
      return (data ?? []) as GuestRow[]
    }
  })
  return (
    <>
      <div className="section-heading"><div><h2>{tr("Guest register")}</h2></div></div>
      <article className="panel">
        <div className="form-grid">
          <TextField label={tr("Search name, mobile or ID")} value={query} onChange={(e) => { setQuery(e.target.value); setPage(0) }} placeholder={tr("e.g. Amina or +255…")} />
          <div className="field">
            <label>{tr("Status")}</label>
            <select value={activeOnly} onChange={(e) => { setActiveOnly(e.target.value); setPage(0) }}>
              <option value="">{tr("All")}</option>
              <option value="true">{tr("Active stays only")}</option>
              <option value="false">{tr("Historical only")}</option>
            </select>
          </div>
        </div>
        {guestsQuery.error && <p className="form-error" role="alert">{uiError(getSupabaseError(guestsQuery.error))}</p>}
        {guestsQuery.isPending ? <SkeletonTable columns={7} /> : (guestsQuery.data ?? []).length === 0 ? (
          <EmptyState title={tr("No guests found")} description={tr("Adjust the search or status filter.")} />
        ) : (
          <div className="table-wrap"><table>
            <thead><tr><th>{tr("Name")}</th><th>{tr("Mobile")}</th><th>{tr("Citizenship")}</th><th>{tr("Room")}</th><th>{tr("Role")}</th><th>{tr("Status")}</th><th>{tr("Arrival")}</th></tr></thead>
            <tbody>
              {(guestsQuery.data ?? []).map((g) => (
                <tr key={g.id + g.created_at}>
                  <td><b>{g.full_name}</b><small>{g.id_type&&g.id_number?`${tr(g.id_type)} ${g.id_number}`:tr("Accompanying guest")}</small></td>
                  <td>{g.phone ?? '—'}</td>
                  <td>{g.citizenship ?? '—'}</td>
                  <td>{g.room_number ?? '—'}</td>
                  <td>{g.is_primary ? tr("Primary") : tr("Accompanying")}</td>
                  <td><StatusPill value={g.is_active ? 'Active' : 'Checked out'} /></td>
                  <td>{new Date(g.created_at).toLocaleDateString()}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
        <div className="pager">
          <button type="button" className="secondary" disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))}>{tr("Previous")}</button>
          <span>{tr("Page") + " "}{page + 1}</span>
          <button type="button" className="secondary" disabled={(guestsQuery.data ?? []).length < pageSize} onClick={() => setPage((p) => p + 1)}>{tr("Next")}</button>
        </div>
      </article>
    </>
  )
}

/* ------------------------- Payment collection ------------------------- */

type CollectionSummary = {
  total_outstanding: number; total_collected: number; unpaid: number
  partial: number; fully_paid: number; overpaid: number
}
type CollectionRow = {
  stay_id: string; room_number: string | null; primary_guest: string | null
  booked: number; paid: number; outstanding: number; status: string
}

export function PaymentCollectionPage({ lodgeId }: { lodgeId: string }) {
  useUiLanguage()
  const queryClient = useQueryClient()
  const [collect, setCollect] = useState<CollectionRow | null>(null)
  const [history, setHistory] = useState<CollectionRow | null>(null)
  const [page, setPage] = useState(0)
  const pageSize = 25
  const collectionQuery = useQuery({
    queryKey: ['reception-payment-collection', lodgeId, page],
    enabled: Boolean(supabase && lodgeId),
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error: e } = await supabase.rpc('get_payment_collection', { p_limit: pageSize, p_offset: page * pageSize })
      if (e) throw e
      return data as { summary: CollectionSummary; rows: CollectionRow[] }
    }
  })
  const summary = collectionQuery.data?.summary
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['reception-payment-collection', lodgeId] })
  return (
    <>
      <div className="section-heading"><div><h2>{tr("Payment collection")}</h2></div></div>
      {collectionQuery.error && <p className="form-error" role="alert">{uiError(getSupabaseError(collectionQuery.error))}</p>}
      {summary && (
        <div className="kpi-grid">
          <Kpi label={tr("Total outstanding")} value={formatTZS(summary.total_outstanding * 100)} tone="warning" />
          <Kpi label={tr("Total collected")} value={formatTZS(summary.total_collected * 100)} tone="positive" />
          <Kpi label={tr("Unpaid stays")} value={String(summary.unpaid)} />
          <Kpi label={tr("Partial")} value={String(summary.partial)} />
          <Kpi label={tr("Fully paid")} value={String(summary.fully_paid)} />
          <Kpi label={tr("Overpayment exceptions")} value={String(summary.overpaid)} tone="negative" />
        </div>
      )}
      <article className="panel">
        <h3>{tr("Stays with outstanding balances")}</h3>
        {collectionQuery.isPending ? <SkeletonTable columns={7} /> : (collectionQuery.data?.rows ?? []).length === 0 ? (
          <EmptyState title={tr("Nothing to collect")} />
        ) : (
          <div className="table-wrap"><table>
            <thead><tr><th>{tr("Room")}</th><th>{tr("Primary guest")}</th><th>{tr("Stay")}</th><th>{tr("Booked")}</th><th>{tr("Paid")}</th><th>{tr("Outstanding")}</th><th>{tr("Status")}</th><th></th></tr></thead>
            <tbody>
              {(collectionQuery.data?.rows ?? []).map((r) => (
                <tr key={r.stay_id}>
                  <td>{r.room_number ?? '—'}</td>
                  <td>{r.primary_guest ?? tr("Restricted")}</td>
                  <td><span title={r.stay_id}>{r.stay_id.slice(0, 8)}</span></td>
                  <td>{formatTZS(r.booked * 100)}</td>
                  <td>{formatTZS(r.paid * 100)}</td>
                  <td>{formatTZS(r.outstanding * 100)}</td>
                  <td><StatusPill value={r.status} /></td>
                  <td className="row-actions">
                    <button type="button" className="secondary" onClick={() => setHistory(r)}>{tr("History")}</button>
                    <button type="button" disabled={r.status === 'FULLY_PAID'} onClick={() => setCollect(r)}>{tr("Collect")}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
        <div className="pager">
          <button type="button" className="secondary" disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))}>{tr("Previous")}</button>
          <span>{tr("Page") + " "}{page + 1}</span>
          <button type="button" className="secondary" disabled={(collectionQuery.data?.rows ?? []).length < pageSize} onClick={() => setPage((p) => p + 1)}>{tr("Next")}</button>
        </div>
      </article>
      {collect && <CollectPaymentDrawer row={collect} onClose={() => setCollect(null)} onDone={async () => { setCollect(null); await refresh() }} />}
      {history && <PaymentHistoryDrawer row={history} lodgeId={lodgeId} onClose={() => setHistory(null)} />}
    </>
  )
}

function CollectPaymentDrawer({ row, onClose, onDone }: {
  row: CollectionRow; onClose: () => void; onDone: () => Promise<void>
}) {
  useUiLanguage()
  const requestId = useRef(crypto.randomUUID())
  const receiptRequestId = useRef(crypto.randomUUID())
  const [amount, setAmount] = useState(row.outstanding)
  const [method, setMethod] = useState<string>('Cash')
  const [externalRef, setExternalRef] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [receiptCode, setReceiptCode] = useState<string | null>(null)

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase) { setError('Supabase is not configured.'); return }
    setError(null)
    if (!Number.isSafeInteger(amount) || amount <= 0) { setError('Enter a positive whole-TZS amount.'); return }
    if (amount > row.outstanding) { setError('Amount exceeds the outstanding balance (overpayment is not permitted).'); return }
    setBusy(true)
    try {
      const { data: payId, error: payErr } = await supabase.rpc('record_payment', {
        p_stay: row.stay_id, p_amount: amount, p_method: method, p_request: requestId.current
      })
      if (payErr) throw payErr
      requestId.current = crypto.randomUUID()
      const { data: recId, error: recErr } = await supabase.rpc('create_internal_receipt', {
        p_payment: payId as string, p_request: receiptRequestId.current
      })
      if (recErr) throw recErr
      receiptRequestId.current = crypto.randomUUID()
      setReceiptCode(recId as string)
      await onDone()
    } catch (e) {
      setError(getSupabaseError(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer eyebrow={`${tr("Stay")} ${row.stay_id.slice(0, 8)} · ${tr("Outstanding")} ${formatTZS(row.outstanding * 100)}`}
      title={tr("Collect payment")} onClose={onClose}
      footer={receiptCode ? <button type="button" className="primary" onClick={onClose}>{tr("Done")}</button> : <>
        <button type="button" className="secondary" onClick={onClose}>{tr("Cancel")}</button>
        <SubmitButton busy={busy} form="collect-form" className="primary" idle={tr("Confirm payment")} pending={tr("Saving…")} />
      </>}>
      {receiptCode ? (
        <div className="receipt-issued">
          <ReceiptText size={28} />
          <h3>{tr("Payment recorded")}</h3>
          <p>{tr("Internal receipt") + " "}{receiptCode.slice(0, 8)}{" " + tr("was issued.")}</p>
          <p className="field-hint">{tr("INTERNAL RECEIPT — NOT AN OFFICIAL TRA FISCAL RECEIPT")}</p>
        </div>
      ) : (
        <form id="collect-form" className="form-grid" onSubmit={(e) => void submit(e)}>
          <TextField label={tr("Stay reference")} value={row.stay_id} readOnly />
          <TextField label={tr("Outstanding (TZS)")} value={row.outstanding} readOnly />
          <TextField type="number" min={1} step={1} label={tr("Amount (TZS)")} value={amount} onChange={(e) => setAmount(Number(e.target.value))} />
          <SelectField label={tr("Payment method")} options={[...PAYMENT_METHODS]} value={method} onChange={(e) => setMethod(e.target.value)} />
          <TextField label={tr("External transaction reference (optional)")} value={externalRef} onChange={(e) => setExternalRef(e.target.value)} placeholder={tr("M-Pesa confirmation code")} />
          {error && <p className="form-error" role="alert">{uiError(error)}</p>}
          <p className="field-hint">{tr("Verify actual mobile-money funds before recording a payment.")}</p>
        </form>
      )}
    </Drawer>
  )
}

function PaymentHistoryDrawer({ row, lodgeId, onClose }: {
  row: CollectionRow; lodgeId: string; onClose: () => void
}) {
  useUiLanguage()
  const historyQuery = useQuery({
    queryKey: ['payment-history', row.stay_id],
    enabled: Boolean(supabase),
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error: e } = await supabase.rpc('get_payment_history', { p_stay: row.stay_id })
      if (e) throw e
      return (data ?? []) as { payment_id: string; amount: number; method: string; received_at: string; receipt_id: string | null }[]
    }
  })
  return (
    <Drawer eyebrow={`${tr("Room")} ${row.room_number ?? '—'}`} title={tr("Payment history")} onClose={onClose}
      footer={<button type="button" className="secondary" onClick={onClose}>{tr("Close")}</button>}>
      {historyQuery.error && <p className="form-error" role="alert">{uiError(getSupabaseError(historyQuery.error))}</p>}
      {historyQuery.isPending ? <SkeletonTable columns={4} /> : (historyQuery.data ?? []).length === 0 ? (
        <EmptyState title={tr("No payments")} />
      ) : (
        <div className="table-wrap"><table>
          <thead><tr><th>{tr("Amount")}</th><th>{tr("Method")}</th><th>{tr("Received")}</th><th>{tr("Receipt")}</th></tr></thead>
          <tbody>
            {(historyQuery.data ?? []).map((p) => (
              <tr key={p.payment_id}>
                <td>{formatTZS(p.amount * 100)}</td>
                <td>{tr(p.method)}</td>
                <td>{new Date(p.received_at).toLocaleString()}</td>
                <td>{p.receipt_id ? tr("Issued") : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      <p className="field-hint">{tr("Booked value") + " "}{formatTZS(row.booked * 100)}{" " + tr("· Paid") + " "}{formatTZS(row.paid * 100)}{" " + tr("· Outstanding") + " "}{formatTZS(row.outstanding * 100)}</p>
      {lodgeId && null}
    </Drawer>
  )
}

/* ------------------------------ Receipts ------------------------------ */

export function ReceiptsPage({ lodgeId }: { lodgeId: string }) {
  useUiLanguage()
  const [selected, setSelected] = useState<string | null>(null)
  const listQuery = useQuery({
    queryKey: ['reception-receipts', lodgeId],
    enabled: Boolean(supabase && lodgeId),
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error: e } = await supabase.from('receipts')
        .select('id,lodge_id,payment_id,receipt_code,created_by,created_at,classification,guest_name_snapshot,amount_snapshot,method_snapshot')
        .eq('lodge_id', lodgeId).order('created_at', { ascending: false }).limit(50)
      if (e) throw e
      return data
    }
  })
  return (
    <>
      <div className="section-heading"><div><h2>{tr("Internal receipts")}</h2></div></div>
      {listQuery.error && <p className="form-error" role="alert">{uiError(getSupabaseError(listQuery.error))}</p>}
      {listQuery.isPending ? <SkeletonTable columns={6} /> : (listQuery.data ?? []).length === 0 ? (
        <EmptyState title={tr("No receipts yet")} />
      ) : (
        <article className="panel"><div className="table-wrap"><table>
          <thead><tr><th>{tr("Receipt")}</th><th>{tr("Guest")}</th><th>{tr("Amount")}</th><th>{tr("Method")}</th><th>{tr("Issued")}</th><th></th></tr></thead>
          <tbody>
            {(listQuery.data ?? []).map((r) => (
              <tr key={r.id}>
                <td><span title={r.id}>{r.receipt_code}</span></td>
                <td>{r.guest_name_snapshot ?? '—'}</td>
                <td>{r.amount_snapshot != null ? formatTZS(Number(r.amount_snapshot) * 100) : '—'}</td>
                <td>{r.method_snapshot ?? '—'}</td>
                <td>{new Date(r.created_at).toLocaleString()}</td>
                <td><button type="button" className="secondary" onClick={() => setSelected(r.id)}>{tr("View")}</button></td>
              </tr>
            ))}
          </tbody>
        </table></div></article>
      )}
      {selected && <ReceiptDetailDrawer receiptId={selected} onClose={() => setSelected(null)} />}
    </>
  )
}

type ReceiptDetail = {
  id: string; receipt_code: string; classification: string; status: string
  created_at: string; guest_name: string | null; room_number: string | null
  amount: number | null; method: string | null; rate: number | null; nights: number | null
  check_in: string | null; expected_out: string | null
  total_paid_at_issuance: number | null; outstanding_at_issuance: number | null
  note: string
}

function ReceiptDetailDrawer({ receiptId, onClose }: { receiptId: string; onClose: () => void }) {
  useUiLanguage()
  const detailQuery = useQuery({
    queryKey: ['receipt-detail', receiptId],
    enabled: Boolean(supabase && receiptId),
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error: e } = await supabase.rpc('get_receipt_detail', { p_receipt: receiptId })
      if (e) throw e
      return data as ReceiptDetail
    }
  })
  const d = detailQuery.data
  return (
    <Drawer eyebrow={tr("Internal receipt")} title={d?.receipt_code ?? tr("Receipt")} onClose={onClose}
      footer={<>
        <button type="button" className="secondary" onClick={() => window.print()}><Printer size={16} />{" " + tr("Reprint")}</button>
        <button type="button" className="primary" onClick={onClose}>{tr("Close")}</button>
      </>}>
      {detailQuery.error && <p className="form-error" role="alert">{uiError(getSupabaseError(detailQuery.error))}</p>}
      {detailQuery.isPending || !d ? <SkeletonCard lines={6} /> : (
        <dl className="receipt-detail">
          <div><dt>{tr("Classification")}</dt><dd>{tr(d.classification==='INTERNAL_ONLY'?'Internal only':d.classification)}</dd></div>
          <div><dt>{tr("Guest")}</dt><dd>{d.guest_name ?? '—'}</dd></div>
          <div><dt>{tr("Room")}</dt><dd>{d.room_number ?? '—'}</dd></div>
          <div><dt>{tr("Amount paid")}</dt><dd>{d.amount != null ? formatTZS(d.amount * 100) : '—'}</dd></div>
          <div><dt>{tr("Method")}</dt><dd>{d.method ? tr(d.method) : '—'}</dd></div>
          <div><dt>{tr("Rate × nights")}</dt><dd>{d.rate != null && d.nights != null ? `${formatTZS(d.rate * 100)} × ${d.nights}` : '—'}</dd></div>
          <div><dt>{tr("Stay")}</dt><dd>{d.check_in && d.expected_out ? `${new Date(d.check_in).toLocaleDateString()} → ${new Date(d.expected_out).toLocaleDateString()}` : '—'}</dd></div>
          <div><dt>{tr("Total paid at issuance")}</dt><dd>{d.total_paid_at_issuance != null ? formatTZS(d.total_paid_at_issuance * 100) : '—'}</dd></div>
          <div><dt>{tr("Outstanding at issuance")}</dt><dd>{d.outstanding_at_issuance != null ? formatTZS(d.outstanding_at_issuance * 100) : '—'}</dd></div>
          <div><dt>{tr("Issued")}</dt><dd>{new Date(d.created_at).toLocaleString()}</dd></div>
        </dl>
      )}
      <p className="warning-text">{d?.note ?? tr("INTERNAL RECEIPT — NOT AN OFFICIAL TRA FISCAL RECEIPT")}</p>
    </Drawer>
  )
}
