import { tr, useUiLanguage, uiError } from "../../lib/i18n"
import { useState, useRef } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase, getSupabaseError } from '../../lib/supabase'
import { formatTZS } from '../../lib/money'
import { Kpi } from '../../components/Kpi'
import { StatusPill } from '../../components/StatusPill'
import { TextField, SelectField, SubmitButton } from '../../components/FormField'
import { EmptyState } from '../../components/EmptyState'
import { SkeletonCard, SkeletonTable } from '../../components/Skeleton'
import type { Database } from '../../types/database'

type Room = Database['public']['Tables']['rooms']['Row']
const STANDARD_ROOM_TYPES = ['Standard', 'Single', 'Double', 'Twin', 'Triple', 'Deluxe', 'Executive', 'Family', 'Suite', 'Dormitory']
const money = (value: number) => formatTZS(value * 100)
const requireClient = () => { if (!supabase) throw new Error('Supabase is not configured.'); return supabase }

export function OwnerWorkspace({ lodgeId, page }: { lodgeId: string; page: string }) {
  useUiLanguage()
  if (page === 'rooms') return <RoomManager lodgeId={lodgeId} />
  if (page === 'settings') return <LodgeSettings lodgeId={lodgeId} />
  if (page === 'guest-ledger') return <OwnerLedger lodgeId={lodgeId} />
  return <OwnerOverview lodgeId={lodgeId} reports={page === 'revenue'} />
}

function OwnerOverview({ lodgeId, reports }: { lodgeId: string; reports: boolean }) {
  useUiLanguage()
  const dashboard = useQuery({
    queryKey: ['owner-overview', lodgeId],
    queryFn: async () => {
      const now = new Date()
      const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
      const { data, error } = await requireClient().rpc('dashboard', { p_from: start.toISOString(), p_to: now.toISOString() })
      if (error) throw error
      return data.find(row => row.lodge_id === lodgeId)
    }
  })
  const summaries = useQuery({
    queryKey: ['owner-reports', lodgeId], enabled: reports,
    queryFn: async () => {
      const { data, error } = await requireClient().from('monthly_lodge_summaries').select('*').eq('lodge_id', lodgeId).order('period', { ascending: false }).limit(12)
      if (error) throw error
      return data
    }
  })
  const shifts = useQuery({
    queryKey: ['owner-shifts', lodgeId], enabled: reports,
    queryFn: async () => {
      const { data, error } = await requireClient().from('staff_shifts').select('*').eq('lodge_id', lodgeId).order('opened_at', { ascending: false }).limit(30)
      if (error) throw error
      return data
    }
  })
  if (dashboard.error) return <p role="alert" className="form-error">{uiError(getSupabaseError(dashboard.error))}</p>
  if (dashboard.isPending) return <SkeletonCard lines={5} />
  const row = dashboard.data
  if (!row) return <EmptyState title={tr("No lodge data")} />
  return <>
    <div className="section-heading"><h2>{row.lodge_name}</h2><span className="muted-text">{tr("Current month")}</span></div>
    <div className="kpi-grid"><Kpi label={tr("Booked turnover")} value={money(Number(row.booked_turnover))} /><Kpi label={tr("Payments collected")} value={money(Number(row.cash_collected))} /><Kpi label={tr("Occupied rooms")} value={String(row.occupied) + ' / ' + String(row.rooms)} /><Kpi label={tr("Guest nights")} value={String(row.booked_nights)} /></div>
    {reports && <>
      <article className="panel"><h2>{tr("Monthly summaries")}</h2>{summaries.error ? <p className="form-error">{uiError(getSupabaseError(summaries.error))}</p> : summaries.isPending ? <SkeletonTable columns={4} /> : !summaries.data?.length ? <EmptyState title={tr("No monthly summaries yet")} description={tr("Generated monthly.")} /> : <div className="table-wrap"><table><thead><tr><th>{tr("Month")}</th><th>{tr("Booked")}</th><th>{tr("Collected")}</th><th>{tr("Expenses")}</th></tr></thead><tbody>{summaries.data.map(r => <tr key={r.id}><td>{r.period.slice(0, 7)}</td><td>{money(r.booked_turnover)}</td><td>{money(r.collected)}</td><td>{money(r.expenses)}</td></tr>)}</tbody></table></div>}</article>
      <article className="panel"><h2>{tr("Recent cash shifts")}</h2>{shifts.error ? <p className="form-error">{uiError(getSupabaseError(shifts.error))}</p> : shifts.isPending ? <SkeletonTable columns={5} /> : !shifts.data?.length ? <EmptyState title={tr("No shifts yet")} /> : <div className="table-wrap"><table><thead><tr><th>{tr("Opened")}</th><th>{tr("Status")}</th><th>{tr("Expected")}</th><th>{tr("Counted")}</th><th>{tr("Difference")}</th></tr></thead><tbody>{shifts.data.map(s => <tr key={s.id}><td>{new Date(s.opened_at).toLocaleString()}</td><td>{s.closed_at ? tr("Closed") : tr("Open")}</td><td>{s.expected_cash == null ? '—' : money(s.expected_cash)}</td><td>{s.counted_cash == null ? '—' : money(s.counted_cash)}</td><td>{s.difference == null ? '—' : money(s.difference)}</td></tr>)}</tbody></table></div>}</article>
    </>}
  </>
}

function RoomManager({ lodgeId }: { lodgeId: string }) {
  useUiLanguage()
  const client = useQueryClient()
  const req = useRef(crypto.randomUUID())
  const [editing, setEditing] = useState<Room | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const rooms = useQuery({ queryKey: ['owner-rooms', lodgeId], queryFn: async () => {
    const { data, error } = await requireClient().from('rooms').select('*').eq('lodge_id', lodgeId).order('number')
    if (error) throw error
    return data
  } })
  const categories = useQuery({ queryKey: ['owner-room-categories', lodgeId], queryFn: async () => {
    const { data, error } = await requireClient().from('room_categories').select('name').eq('lodge_id', lodgeId).eq('active', true).order('name')
    if (error) throw error
    return data
  } })
  const configured = (categories.data ?? []).map(category => category.name)
  const typeOptions = configured.length ? configured : [...new Set([...STANDARD_ROOM_TYPES, ...(rooms.data ?? []).map(room => room.room_type)])]
  const inactiveType = Boolean(editing && !typeOptions.includes(editing.room_type))
  const defaultType = editing ? (inactiveType ? '' : editing.room_type) : typeOptions.includes('Standard') ? 'Standard' : typeOptions[0]
  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    const number = String(values.get('number') ?? '').trim()
    const type = String(values.get('type') ?? '').trim()
    const rate = Number(values.get('rate'))
    const capacity = Number(values.get('capacity'))
    const extra = Number(values.get('extra'))
    if (categories.isPending || categories.isError || !number || !typeOptions.includes(type) || !Number.isSafeInteger(rate) || rate <= 0 || !Number.isInteger(capacity) || capacity < 1 || capacity > 20 || !Number.isSafeInteger(extra) || extra < 0) { setError('Enter valid room details and whole-number amounts.'); return }
    setBusy(true); setError(''); setMessage('')
    try {
      let id = editing?.id
      if (id) {
        const { error } = await requireClient().rpc('update_room', { p_room: id, p_number: number, p_room_type: type, p_rate: rate })
        if (error) throw error
      } else {
        const { data, error } = await requireClient().rpc('create_room', { p_lodge: lodgeId, p_number: number, p_room_type: type, p_rate: rate, p_request: req.current })
        if (error) throw error
        if (!data) throw new Error('Room creation returned no room ID.')
        id = data
      }
      const { error } = await requireClient().rpc('configure_room_capacity', { p_room: id, p_max_occupancy: capacity, p_additional_guest_charge: extra })
      if (error) throw error
      req.current = crypto.randomUUID(); setEditing(null); form.reset(); setMessage('Room saved.')
    } catch (e) { setError(getSupabaseError(e)) }
    finally { setBusy(false); await client.invalidateQueries({ queryKey: ['owner-rooms', lodgeId] }); await client.invalidateQueries({ queryKey: ['owner-overview', lodgeId] }) }
  }
  return <><article className="panel"><h2>{editing ? tr("Edit room ") + editing.number : tr("Add room")}</h2>
    <form key={editing?.id ?? 'new'} className="form-stack" onSubmit={save}><div className="form-grid">
      <TextField name="number" label={tr("Room number")} defaultValue={editing?.number} required maxLength={20} />
      <SelectField key={typeOptions.join('|')} name="type" label={tr("Room type")} options={inactiveType ? ['', ...typeOptions] : typeOptions} defaultValue={defaultType} hint={inactiveType ? tr("Choose an active room category.") : undefined} disabled={categories.isPending || categories.isError} required />
      <TextField name="rate" label={tr("Nightly rate (TZS)")} type="number" min={1} step={1} defaultValue={editing?.rate} required />
      <TextField name="capacity" label={tr("Maximum guests")} type="number" min={1} max={20} defaultValue={editing?.max_occupancy ?? 1} required />
      <TextField name="extra" label={tr("Extra guest charge (TZS)")} type="number" min={0} step={1} defaultValue={editing?.additional_guest_charge ?? 0} required />
    </div>{categories.isError && <p className="form-error" role="alert">{tr("Could not load room types.") + " "}<button type="button" className="link-button" onClick={()=>void categories.refetch()}>{tr("Retry")}</button></p>}{error && <p className="form-error" role="alert">{uiError(error)}</p>}{message && <p className="form-success" role="status">{tr(message)}</p>}
    <div><SubmitButton busy={busy} disabled={categories.isPending || categories.isError} idle={editing ? tr("Save changes") : tr("Add room")} pending={tr("Saving…")} className="primary" /> {editing && <button type="button" className="secondary" disabled={busy} onClick={() => setEditing(null)}>{tr("Cancel")}</button>}</div></form></article>
    <article className="panel"><h2>{tr("Rooms")}</h2>{rooms.error ? <p className="form-error">{uiError(getSupabaseError(rooms.error))}</p> : rooms.isPending ? <SkeletonTable columns={5} /> : !rooms.data?.length ? <EmptyState title={tr("No rooms yet")} /> : <div className="table-wrap"><table><thead><tr><th>{tr("Room")}</th><th>{tr("Type")}</th><th>{tr("Rate")}</th><th>{tr("Capacity")}</th><th>{tr("Status")}</th><th></th></tr></thead><tbody>{rooms.data.map(room => <tr key={room.id}><td>{room.number}</td><td>{tr(room.room_type)}</td><td>{money(room.rate)}</td><td>{room.max_occupancy}</td><td><StatusPill value={room.status} /></td><td><button className="secondary" disabled={busy} onClick={() => { setEditing(room); setError(''); setMessage('') }}>{tr("Edit")}</button></td></tr>)}</tbody></table></div>}</article></>
}

function OwnerLedger({ lodgeId }: { lodgeId: string }) {
  useUiLanguage()
  const ledger = useQuery({ queryKey: ['owner-ledger', lodgeId], queryFn: async () => {
    const { data, error } = await requireClient().rpc('owner_stay_ledger_v2', { p_lodge: lodgeId, p_limit: 100 })
    if (error) throw error
    return data

  } })
  return <article className="panel"><h2>{tr("Recent stays")}</h2>{ledger.error ? <p className="form-error">{uiError(getSupabaseError(ledger.error))}</p> : ledger.isPending ? <SkeletonTable columns={8} /> : !ledger.data?.length ? <EmptyState title={tr("No stays yet")} /> : <div className="table-wrap"><table><thead><tr><th>{tr("Guest")}</th><th>{tr("Guest ID")}</th><th>{tr("Room")}</th><th>{tr("Check-in")}</th><th>{tr("Booked")}</th><th>{tr("Paid")}</th><th>{tr("Balance")}</th><th>{tr("Status")}</th></tr></thead><tbody>{ledger.data.map(s => <tr key={s.stay_id}><td>{s.guest_name}</td><td><code>{s.guest_reference??"—"}</code></td><td>{s.room}</td><td>{new Date(s.check_in).toLocaleDateString()}</td><td>{money(s.booked)}</td><td>{money(s.paid)}</td><td>{money(Number(s.booked) - Number(s.paid))}</td><td>{s.check_out ? tr("Checked out") : tr("Active")}</td></tr>)}</tbody></table></div>}</article>
}

function LodgeSettings({ lodgeId }: { lodgeId: string }) {
  useUiLanguage()
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const lodge = useQuery({ queryKey: ['owner-lodge', lodgeId], queryFn: async () => { const { data, error } = await requireClient().from('lodges').select('id,name,region,district,council,ward,phone,street').eq('id', lodgeId).single(); if (error) throw error; return data } })
  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const form = new FormData(event.currentTarget); setBusy(true); setError(''); setMessage('')
    try {
      const { error } = await requireClient().rpc('update_lodge', { p_lodge: lodgeId, p_name: String(form.get('name') ?? '').trim(), p_phone: String(form.get('phone') ?? '').trim() || null, p_street: String(form.get('street') ?? '').trim() || null })
      if (error) throw error
      setMessage('Settings saved.'); await queryClient.invalidateQueries({ queryKey: ['owner-lodge', lodgeId] }); await queryClient.invalidateQueries({ queryKey: ['owner-overview', lodgeId] })
    } catch (e) { setError(getSupabaseError(e)) } finally { setBusy(false) }
  }
  if (lodge.error) return <p className="form-error">{uiError(getSupabaseError(lodge.error))}</p>
  if (!lodge.data) return <SkeletonCard lines={4} />
  return <article className="panel"><h2>{tr("Lodge details")}</h2><p>{[lodge.data.ward, lodge.data.council, lodge.data.district, lodge.data.region].filter(Boolean).join(' · ')}</p><form className="form-stack" onSubmit={save}><div className="form-grid"><TextField name="name" label={tr("Lodge name")} defaultValue={lodge.data.name} required maxLength={200} /><TextField name="phone" label={tr("Phone")} defaultValue={lodge.data.phone ?? ''} maxLength={32} /><TextField name="street" label={tr("Street / address")} defaultValue={lodge.data.street ?? ''} maxLength={200} /></div>{error && <p className="form-error" role="alert">{uiError(error)}</p>}{message && <p className="form-success" role="status">{tr(message)}</p>}<div><SubmitButton busy={busy} idle={tr("Save settings")} pending={tr("Saving…")} className="primary" /></div></form></article>
}
