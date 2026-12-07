import { useMemo, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { FileSearch, Gavel, Plus } from 'lucide-react'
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

type LodgeOption = { id: string; name: string }
type ReturnRow = { id: string; lodge_id: string; period: string; declared_turnover: number; status: string; submitted_at: string | null; review_notes: string | null; reviewed_at: string | null }
type NoticeRow = { id: string; lodge_id: string; notice_type: string; reference: string; reason_code: string; status: string; created_at: string }

const OPEN_STATUSES = ['submitted_internal', 'under_review', 'queried']

function useTraData() {
  const lodges = useQuery({
    queryKey: ['tra-lodges'],
    queryFn: async () => {
      const { data, error } = await client().from('lodges').select('id,name').order('name')
      if (error) throw error
      return data as LodgeOption[]
    }
  })
  const returns = useQuery({
    queryKey: ['tra-returns'],
    queryFn: async () => {
      const { data, error } = await client().from('returns')
        .select('id,lodge_id,period,declared_turnover,status,submitted_at,review_notes,reviewed_at')
        .order('period', { ascending: false }).limit(500)
      if (error) throw error
      return data as ReturnRow[]
    }
  })
  const notices = useQuery({
    queryKey: ['tra-notices'],
    queryFn: async () => {
      const { data, error } = await client().from('audit_notices')
        .select('id,lodge_id,notice_type,reference,reason_code,status,created_at').order('created_at', { ascending: false })
      if (error) throw error
      return data as NoticeRow[]
    }
  })
  return { lodges, returns, notices }
}

function monthLabel(period: string) {
  return new Date(`${period}T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
}

export function TraAnalyticsPage() {
  const data = useTraData()
  const rows = useMemo(() => data.returns.data ?? [], [data.returns.data])
  const byMonth = useMemo(() => {
    const groups = new Map<string, { period: string; count: number; declared: number; open: number; accepted: number }>()
    for (const row of rows) {
      const group = groups.get(row.period) ?? { period: row.period, count: 0, declared: 0, open: 0, accepted: 0 }
      group.count += 1
      group.declared += Number(row.declared_turnover)
      if (OPEN_STATUSES.includes(row.status)) group.open += 1
      if (row.status === 'accepted_internal') group.accepted += 1
      groups.set(row.period, group)
    }
    return [...groups.values()].sort((a, b) => b.period.localeCompare(a.period))
  }, [rows])
  const declaredTotal = rows.reduce((sum, row) => sum + Number(row.declared_turnover), 0)
  const awaiting = rows.filter((row) => OPEN_STATUSES.includes(row.status)).length
  const loadError = data.returns.error
  return <>
    <div className="section-heading"><div><p className="eyebrow">Tax administration</p><h2>Analytics</h2></div></div>
    {loadError && <p className="form-error" role="alert">{getSupabaseError(loadError)}</p>}
    {data.returns.isPending ? <SkeletonKpiRow count={3} /> : <div className="kpi-grid">
      <Kpi label="Declared turnover" value={formatWholeTzs(declaredTotal)} note={`${rows.length} returns`} />
      <Kpi label="Awaiting review" value={String(awaiting)} tone={awaiting > 0 ? 'warning' : 'neutral'} />
      <Kpi label="Accepted" value={String(rows.filter((row) => row.status === 'accepted_internal').length)} tone="positive" />
    </div>}
    <article className="panel">
      <div className="panel-head"><h3>By month</h3><span className="access-note">Across all lodges in your jurisdiction</span></div>
      {data.returns.isPending ? <SkeletonTable columns={5} /> : byMonth.length === 0 ? (
        <EmptyState title="No returns yet" description="Returns submitted by lodge owners appear here." />
      ) : (
        <div className="table-wrap"><table>
          <thead><tr><th>Month</th><th>Returns</th><th>Declared turnover</th><th>Awaiting review</th><th>Accepted</th></tr></thead>
          <tbody>{byMonth.map((group) => <tr key={group.period}>
            <td>{monthLabel(group.period)}</td>
            <td>{group.count}</td>
            <td>{formatWholeTzs(group.declared)}</td>
            <td>{group.open}</td>
            <td>{group.accepted}</td>
          </tr>)}</tbody>
        </table></div>
      )}
    </article>
  </>
}

export function TraFiscalizationPage() {
  const data = useTraData()
  const [reviewingId, setReviewingId] = useState<string | null>(null)
  const lodgeName = useMemo(() => new Map((data.lodges.data ?? []).map((lodge) => [lodge.id, lodge.name])), [data.lodges.data])
  const rows = useMemo(() => data.returns.data ?? [], [data.returns.data])
  const reviewing = rows.find((row) => row.id === reviewingId) ?? null
  const loadError = data.returns.error ?? data.lodges.error
  return <>
    <div className="section-heading"><div><p className="eyebrow">Tax administration</p><h2>Return review</h2></div></div>
    {loadError && <p className="form-error" role="alert">{getSupabaseError(loadError)}</p>}
    <article className="panel">
      <div className="panel-head"><h3>Returns</h3><span className="access-note">Open returns first</span></div>
      {data.returns.isPending ? <SkeletonTable columns={6} /> : rows.length === 0 ? (
        <EmptyState title="No returns to review" description="Submitted returns appear here for review." />
      ) : (
        <div className="table-wrap"><table>
          <thead><tr><th>Lodge</th><th>Month</th><th>Declared turnover</th><th>Status</th><th>Review notes</th><th><span className="sr-only">Action</span></th></tr></thead>
          <tbody>{[...rows].sort((a, b) => Number(OPEN_STATUSES.includes(b.status)) - Number(OPEN_STATUSES.includes(a.status))).map((row) => <tr key={row.id}>
            <td><b>{lodgeName.get(row.lodge_id) ?? 'Lodge'}</b></td>
            <td>{monthLabel(row.period)}</td>
            <td>{formatWholeTzs(Number(row.declared_turnover))}</td>
            <td><StatusPill value={row.status} /></td>
            <td>{row.review_notes ?? '—'}</td>
            <td>{OPEN_STATUSES.includes(row.status) && <button type="button" className="secondary" onClick={() => setReviewingId(row.id)}><Gavel size={16} aria-hidden="true" /> Review</button>}</td>
          </tr>)}</tbody>
        </table></div>
      )}
    </article>
    {reviewing && <ReviewDrawer row={reviewing} lodgeName={lodgeName.get(reviewing.lodge_id) ?? 'Lodge'} onClose={() => setReviewingId(null)} />}
  </>
}

const DECISIONS = [
  { value: 'under_review', label: 'Mark as under review' },
  { value: 'queried', label: 'Raise a query' },
  { value: 'accepted_internal', label: 'Accept return' }
] as const

function ReviewDrawer({ row, lodgeName, onClose }: { row: ReturnRow; lodgeName: string; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [decision, setDecision] = useState<(typeof DECISIONS)[number]['value']>('under_review')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy || done) return
    setError(null)
    const trimmed = notes.trim()
    if (!trimmed) { setError('Write the review notes.'); return }
    setBusy(true)
    try {
      // review_return changes the return's state, so a repeat after success is refused by the backend.
      const { error: rpcError } = await client().rpc('review_return', { p_return: row.id, p_decision: decision, p_notes: trimmed })
      if (rpcError) throw rpcError
      setDone(true)
      await queryClient.invalidateQueries({ queryKey: ['tra-returns'] })
    } catch (requestError) {
      setError(getSupabaseError(requestError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer eyebrow={`${lodgeName} · ${monthLabel(row.period)}`} title={done ? 'Review saved' : 'Review return'} onClose={onClose} footer={done ? (
      <button type="button" className="primary" onClick={onClose}>Done</button>
    ) : (<>
      <button type="button" className="secondary" onClick={onClose}>Cancel</button>
      <SubmitButton busy={busy} form="review-form" className="primary" idle="Save review" pending="Saving…" />
    </>)}>
      <div className="drawer-total"><span>Declared turnover</span><strong>{formatWholeTzs(Number(row.declared_turnover))}</strong></div>
      {done ? <p className="drawer-note">The review is recorded on the return.</p> : <>
        <form id="review-form" className="form-grid" onSubmit={(event) => void submit(event)}>
          <div className="field">
            <label htmlFor="review-decision">Decision</label>
            <select id="review-decision" value={decision} disabled={busy} onChange={(event) => setDecision(event.target.value as typeof decision)}>
              {DECISIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="review-notes">Review notes</label>
            <textarea id="review-notes" rows={4} value={notes} disabled={busy} onChange={(event) => setNotes(event.target.value)} />
          </div>
        </form>
        {error && <p className="form-error" role="alert">{error}</p>}
      </>}
    </Drawer>
  )
}

export function TraAuditsPage() {
  const data = useTraData()
  const [creating, setCreating] = useState(false)
  const lodgeName = useMemo(() => new Map((data.lodges.data ?? []).map((lodge) => [lodge.id, lodge.name])), [data.lodges.data])
  const rows = data.notices.data ?? []
  const loadError = data.notices.error ?? data.lodges.error
  return <>
    <div className="section-heading">
      <div><p className="eyebrow">Tax administration</p><h2>Audit notices</h2></div>
      <button type="button" className="primary" onClick={() => setCreating(true)}><Plus size={16} aria-hidden="true" /> New notice</button>
    </div>
    {loadError && <p className="form-error" role="alert">{getSupabaseError(loadError)}</p>}
    <article className="panel">
      <div className="panel-head"><h3>Notices issued</h3><FileSearch size={18} aria-hidden="true" /></div>
      {data.notices.isPending ? <SkeletonTable columns={6} /> : rows.length === 0 ? (
        <EmptyState title="No notices yet" description="Audit notices you issue to a lodge appear here." />
      ) : (
        <div className="table-wrap"><table>
          <thead><tr><th>Lodge</th><th>Type</th><th>Reference</th><th>Reason</th><th>Status</th><th>Issued</th></tr></thead>
          <tbody>{rows.map((row) => <tr key={row.id}>
            <td><b>{lodgeName.get(row.lodge_id) ?? 'Lodge'}</b></td>
            <td>{row.notice_type}</td>
            <td><code>{row.reference}</code></td>
            <td>{row.reason_code.replace(/_/g, ' ').toLowerCase()}</td>
            <td><StatusPill value={row.status} /></td>
            <td>{new Date(row.created_at).toLocaleDateString()}</td>
          </tr>)}</tbody>
        </table></div>
      )}
    </article>
    {creating && <NoticeDrawer lodges={data.lodges.data ?? []} onClose={() => setCreating(false)} />}
  </>
}

function NoticeDrawer({ lodges, onClose }: { lodges: LodgeOption[]; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [lodgeId, setLodgeId] = useState(lodges[0]?.id ?? '')
  const [noticeType, setNoticeType] = useState('')
  const [reference, setReference] = useState('')
  const [reasonCode, setReasonCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy || done) return
    setError(null)
    const type = noticeType.trim()
    const ref = reference.trim()
    const reason = reasonCode.trim().toUpperCase().replace(/\s+/g, '_')
    if (!lodgeId) { setError('Choose a lodge.'); return }
    if (!type) { setError('Enter the notice type.'); return }
    if (!/^[A-Za-z0-9._/-]{1,120}$/.test(ref)) { setError('The reference may use letters, numbers, dots, slashes and dashes only.'); return }
    if (!/^[A-Z0-9_]{1,80}$/.test(reason)) { setError('The reason code may use letters, numbers and underscores, for example LICENCE_EXPIRED.'); return }
    setBusy(true)
    try {
      // create_audit_notice has no request id. The reference is unique, so a repeat after success is refused.
      const { error: rpcError } = await client().rpc('create_audit_notice', { p_lodge: lodgeId, p_notice_type: type, p_reference: ref, p_reason_code: reason })
      if (rpcError) throw rpcError
      setDone(true)
      await queryClient.invalidateQueries({ queryKey: ['tra-notices'] })
    } catch (requestError) {
      setError(getSupabaseError(requestError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer eyebrow="Audit notice" title={done ? 'Notice issued' : 'New audit notice'} onClose={onClose} footer={done ? (
      <button type="button" className="primary" onClick={onClose}>Done</button>
    ) : (<>
      <button type="button" className="secondary" onClick={onClose}>Cancel</button>
      <SubmitButton busy={busy} form="notice-form" className="primary" idle="Issue notice" pending="Issuing…" />
    </>)}>
      {done ? <p className="drawer-note">The notice is recorded against the lodge.</p> : <>
        <form id="notice-form" className="form-grid" onSubmit={(event) => void submit(event)}>
          <div className="field">
            <label htmlFor="notice-lodge">Lodge</label>
            <select id="notice-lodge" value={lodgeId} disabled={busy} onChange={(event) => setLodgeId(event.target.value)}>
              {lodges.map((lodge) => <option key={lodge.id} value={lodge.id}>{lodge.name}</option>)}
            </select>
          </div>
          <TextField name="type" label="Notice type" value={noticeType} disabled={busy} onChange={(event) => setNoticeType(event.target.value)} placeholder="For example, return query" />
          <TextField name="reference" label="Reference" value={reference} disabled={busy} hint="Unique. Letters, numbers, dots, slashes and dashes." onChange={(event) => setReference(event.target.value)} />
          <TextField name="reason" label="Reason code" value={reasonCode} disabled={busy} hint="Upper case, for example RETURN_MISMATCH." onChange={(event) => setReasonCode(event.target.value)} />
        </form>
        {error && <p className="form-error" role="alert">{error}</p>}
      </>}
    </Drawer>
  )
}
