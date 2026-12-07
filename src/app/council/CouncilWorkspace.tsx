import { useMemo, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Building2, Calculator, ClipboardCheck, WalletCards } from 'lucide-react'
import { getSupabaseError, supabase } from '../../lib/supabase'
import { Drawer } from '../../components/Drawer'
import { EmptyState } from '../../components/EmptyState'
import { SubmitButton, TextField } from '../../components/FormField'
import { Kpi } from '../../components/Kpi'
import { StatusPill } from '../../components/StatusPill'
import { SkeletonKpiRow, SkeletonTable } from '../../components/Skeleton'
import { formatWholeTzs } from '../../lib/payments'

type LodgeOption = { id: string; name: string; council: string | null }
type AssessmentRow = { id: string; lodge_id: string; period_start: string; declared_turnover: number; applied_rate: number; calculated_amount: number; legal_source: string; status: string; created_at: string }
type CollectionRow = { id: string; assessment_id: string; lodge_id: string; amount: number; reference: string; created_at: string }
type InspectionRow = { id: string; lodge_id: string; notes: string; created_at: string }

const client = () => {
  if (!supabase) throw new Error('Supabase is not configured.')
  return supabase
}

function useCouncilData() {
  const lodges = useQuery({
    queryKey: ['council-lodges'],
    queryFn: async () => {
      const { data, error } = await client().from('lodges').select('id,name,council').order('name')
      if (error) throw error
      return data as LodgeOption[]
    }
  })
  const assessments = useQuery({
    queryKey: ['council-assessments'],
    queryFn: async () => {
      const { data, error } = await client().from('municipal_levy_assessments')
        .select('id,lodge_id,period_start,declared_turnover,applied_rate,calculated_amount,legal_source,status,created_at')
        .order('period_start', { ascending: false })
      if (error) throw error
      return data as AssessmentRow[]
    }
  })
  const collections = useQuery({
    queryKey: ['council-collections'],
    queryFn: async () => {
      const { data, error } = await client().from('municipal_levy_collections')
        .select('id,assessment_id,lodge_id,amount,reference,created_at').order('created_at', { ascending: false })
      if (error) throw error
      return data as CollectionRow[]
    }
  })
  const inspections = useQuery({
    queryKey: ['council-inspections'],
    queryFn: async () => {
      const { data, error } = await client().from('inspections').select('id,lodge_id,notes,created_at').order('created_at', { ascending: false })
      if (error) throw error
      return data as InspectionRow[]
    }
  })
  return { lodges, assessments, collections, inspections }
}

/** Period label such as "December 2026" from a first-of-month date. */
function periodLabel(periodStart: string): string {
  return new Date(`${periodStart}T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
}

/** Turns a month input value ("2026-12") into the first day of that month. */
function firstOfMonth(monthValue: string): string | null {
  return /^\d{4}-\d{2}$/.test(monthValue) ? `${monthValue}-01` : null
}

export function LevyPage() {
  const data = useCouncilData()
  const [estimating, setEstimating] = useState(false)
  const [collectingId, setCollectingId] = useState<string | null>(null)
  const assessments = useMemo(() => data.assessments.data ?? [], [data.assessments.data])
  const collections = useMemo(() => data.collections.data ?? [], [data.collections.data])
  const lodgeName = useMemo(() => new Map((data.lodges.data ?? []).map((lodge) => [lodge.id, lodge.name])), [data.lodges.data])

  const collectedFor = useMemo(() => {
    const totals = new Map<string, number>()
    for (const collection of collections) totals.set(collection.assessment_id, (totals.get(collection.assessment_id) ?? 0) + Number(collection.amount))
    return totals
  }, [collections])

  const rows = assessments.map((assessment) => {
    const collected = collectedFor.get(assessment.id) ?? 0
    return { ...assessment, collected, outstanding: Math.max(0, Number(assessment.calculated_amount) - collected) }
  })
  const assessedTotal = rows.reduce((sum, row) => sum + Number(row.calculated_amount), 0)
  const collectedTotal = rows.reduce((sum, row) => sum + row.collected, 0)
  const collecting = rows.find((row) => row.id === collectingId) ?? null
  const loadError = data.assessments.error ?? data.collections.error ?? data.lodges.error

  return <>
    <div className="section-heading">
      <div><p className="eyebrow">Council</p><h2>Municipal levies</h2></div>
      <button type="button" className="primary" onClick={() => setEstimating(true)}><Calculator size={16} aria-hidden="true" /> New estimate</button>
    </div>
    {loadError && <p className="form-error" role="alert">{getSupabaseError(loadError)}</p>}
    {data.assessments.isPending ? <SkeletonKpiRow count={3} /> : <div className="kpi-grid">
      <Kpi label="Assessed" value={formatWholeTzs(assessedTotal)} />
      <Kpi label="Collected" value={formatWholeTzs(collectedTotal)} tone="positive" />
      <Kpi label="Outstanding" value={formatWholeTzs(assessedTotal - collectedTotal)} tone={assessedTotal > collectedTotal ? 'warning' : 'neutral'} />
    </div>}
    <article className="panel">
      <div className="panel-head"><h3>Estimates by lodge and month</h3><span className="access-note">Internal estimates, not fiscal assessments</span></div>
      {data.assessments.isPending ? <SkeletonTable columns={7} /> : rows.length === 0 ? (
        <EmptyState title="No estimates yet" description="Create an estimate from a lodge's declared turnover for the month." />
      ) : (
        <div className="table-wrap"><table>
          <thead><tr><th>Lodge</th><th>Month</th><th>Turnover</th><th>Rate</th><th>Levy</th><th>Outstanding</th><th><span className="sr-only">Action</span></th></tr></thead>
          <tbody>{rows.map((row) => <tr key={row.id}>
            <td><b>{lodgeName.get(row.lodge_id) ?? 'Lodge'}</b><div className="access-note">{row.legal_source}</div></td>
            <td>{periodLabel(row.period_start)}</td>
            <td>{formatWholeTzs(Number(row.declared_turnover))}</td>
            <td>{(Number(row.applied_rate) * 100).toFixed(2)}%</td>
            <td>{formatWholeTzs(Number(row.calculated_amount))}</td>
            <td><StatusPill value={row.outstanding === 0 ? 'Paid' : 'Pending'} /> {formatWholeTzs(row.outstanding)}</td>
            <td>{row.outstanding > 0 && <button type="button" className="secondary" onClick={() => setCollectingId(row.id)}><WalletCards size={16} aria-hidden="true" /> Record collection</button>}</td>
          </tr>)}</tbody>
        </table></div>
      )}
    </article>
    {estimating && <EstimateDrawer lodges={data.lodges.data ?? []} onClose={() => setEstimating(false)} />}
    {collecting && <RecordCollectionDrawer assessment={collecting} lodgeName={lodgeName.get(collecting.lodge_id) ?? 'Lodge'} onClose={() => setCollectingId(null)} />}
  </>
}

function EstimateDrawer({ lodges, onClose }: { lodges: LodgeOption[]; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [lodgeId, setLodgeId] = useState(lodges[0]?.id ?? '')
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7))
  const [turnover, setTurnover] = useState('')
  const [preview, setPreview] = useState<{ amount: number; rate: number; source: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [attempt, setAttempt] = useState<{ key: string; id: string } | null>(null)

  const parse = () => {
    const period = firstOfMonth(month)
    const amount = Number(turnover)
    if (!lodgeId) return { error: 'Choose a lodge.' }
    if (!period) return { error: 'Choose the month.' }
    if (!Number.isSafeInteger(amount) || amount < 0) return { error: 'Enter the declared turnover as a whole amount, zero or more.' }
    return { period, amount }
  }

  const runPreview = async () => {
    setError(null)
    const input = parse()
    if ('error' in input) { setError(input.error ?? null); return }
    setBusy(true)
    try {
      const { data, error: rpcError } = await client().rpc('calculate_municipal_levy', { p_lodge: lodgeId, p_period: input.period as string, p_turnover: input.amount })
      if (rpcError) throw rpcError
      const row = (data as { applied_rate: number; calculated_amount: number; legal_source: string }[])[0]
      setPreview({ amount: Number(row.calculated_amount), rate: Number(row.applied_rate), source: row.legal_source })
    } catch (requestError) {
      setPreview(null)
      setError(getSupabaseError(requestError))
    } finally {
      setBusy(false)
    }
  }

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError(null)
    const input = parse()
    if ('error' in input) { setError(input.error ?? null); return }
    const key = JSON.stringify([lodgeId, input.period, input.amount])
    const next = attempt?.key === key ? attempt : { key, id: crypto.randomUUID() }
    setAttempt(next)
    setBusy(true)
    try {
      const { error: rpcError } = await client().rpc('create_levy_assessment', {
        p_lodge: lodgeId, p_period: input.period as string, p_turnover: input.amount, p_request: next.id
      })
      if (rpcError) throw rpcError
      setAttempt(null)
      setSaved(true)
      await queryClient.invalidateQueries({ queryKey: ['council-assessments'] })
    } catch (requestError) {
      setError(getSupabaseError(requestError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer eyebrow="Municipal levy" title={saved ? 'Estimate saved' : 'New estimate'} onClose={onClose} footer={saved ? (
      <button type="button" className="primary" onClick={onClose}>Done</button>
    ) : (<>
      <button type="button" className="secondary" disabled={busy} onClick={() => void runPreview()}>Preview</button>
      <SubmitButton busy={busy} form="estimate-form" className="primary" idle={attempt ? 'Retry save' : 'Save estimate'} pending="Saving…" />
    </>)}>
      {saved ? <p className="drawer-note">The estimate is saved for this lodge and month. You can now record collections against it.</p> : <>
        <form id="estimate-form" className="form-grid" onSubmit={(event) => void save(event)}>
          <div className="field">
            <label htmlFor="estimate-lodge">Lodge</label>
            <select id="estimate-lodge" value={lodgeId} disabled={busy || attempt !== null} onChange={(event) => { setLodgeId(event.target.value); setPreview(null) }}>
              {lodges.map((lodge) => <option key={lodge.id} value={lodge.id}>{lodge.name}</option>)}
            </select>
          </div>
          <TextField name="month" type="month" label="Month" value={month} disabled={busy || attempt !== null} onChange={(event) => { setMonth(event.target.value); setPreview(null) }} />
          <TextField name="turnover" type="number" inputMode="numeric" min={0} step={1} label="Declared turnover (TZS)" value={turnover} disabled={busy || attempt !== null} onChange={(event) => { setTurnover(event.target.value); setPreview(null) }} />
        </form>
        {preview && <div className="drawer-total"><span>Levy at {(preview.rate * 100).toFixed(2)}%</span><strong>{formatWholeTzs(preview.amount)}</strong></div>}
        {preview && <p className="field-hint">Legal source: {preview.source}</p>}
        {attempt && !busy && <p className="field-hint" role="status">This estimate is unconfirmed. Retrying sends the same estimate.</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
      </>}
    </Drawer>
  )
}

function RecordCollectionDrawer({ assessment, lodgeName, onClose }: {
  assessment: AssessmentRow & { collected: number; outstanding: number }
  lodgeName: string
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const [amountText, setAmountText] = useState(String(assessment.outstanding))
  const [reference, setReference] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [attempt, setAttempt] = useState<{ key: string; id: string } | null>(null)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError(null)
    const amount = Number(amountText)
    const trimmedReference = reference.trim()
    if (!Number.isSafeInteger(amount) || amount <= 0) { setError('The amount must be a whole number above zero.'); return }
    if (amount > assessment.outstanding) { setError('The amount cannot be more than the outstanding levy.'); return }
    if (!trimmedReference) { setError('Enter the receipt or payment reference.'); return }
    const key = JSON.stringify([assessment.id, amount, trimmedReference])
    const next = attempt?.key === key ? attempt : { key, id: crypto.randomUUID() }
    setAttempt(next)
    setBusy(true)
    try {
      const { error: rpcError } = await client().rpc('record_levy_collection', {
        p_assessment: assessment.id, p_amount: amount, p_reference: trimmedReference, p_request: next.id
      })
      if (rpcError) throw rpcError
      setAttempt(null)
      setDone(true)
      await queryClient.invalidateQueries({ queryKey: ['council-collections'] })
      await queryClient.invalidateQueries({ queryKey: ['council-assessments'] })
    } catch (requestError) {
      setError(getSupabaseError(requestError))
    } finally {
      setBusy(false)
    }
  }

  const locked = attempt !== null || busy
  return (
    <Drawer eyebrow={`${lodgeName} · ${periodLabel(assessment.period_start)}`} title={done ? 'Collection recorded' : 'Record collection'} onClose={onClose} footer={done ? (
      <button type="button" className="primary" onClick={onClose}>Done</button>
    ) : (<>
      <button type="button" className="secondary" onClick={onClose}>Cancel</button>
      <SubmitButton busy={busy} form="collection-form" className="primary" idle={attempt ? 'Retry collection' : 'Record collection'} pending="Saving…" />
    </>)}>
      {done ? <p className="drawer-note">The collection is recorded and the outstanding levy is updated.</p> : <>
        <div className="drawer-total"><span>Outstanding levy</span><strong>{formatWholeTzs(assessment.outstanding)}</strong></div>
        <form id="collection-form" className="form-grid" onSubmit={(event) => void submit(event)}>
          <TextField name="amount" type="number" inputMode="numeric" min={1} max={assessment.outstanding} step={1} label="Amount received (TZS)" value={amountText} disabled={locked} onChange={(event) => setAmountText(event.target.value)} />
          <TextField name="reference" label="Receipt or payment reference" value={reference} disabled={locked} onChange={(event) => setReference(event.target.value)} />
        </form>
        {attempt && !busy && <p className="field-hint" role="status">This collection is unconfirmed. Retrying sends the same collection.</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
      </>}
    </Drawer>
  )
}

export function CollectionsPage() {
  const data = useCouncilData()
  const lodgeName = useMemo(() => new Map((data.lodges.data ?? []).map((lodge) => [lodge.id, lodge.name])), [data.lodges.data])
  const assessmentById = useMemo(() => new Map((data.assessments.data ?? []).map((row) => [row.id, row])), [data.assessments.data])
  const rows = data.collections.data ?? []
  const total = rows.reduce((sum, row) => sum + Number(row.amount), 0)
  return <>
    <div className="section-heading"><div><p className="eyebrow">Council</p><h2>Collections</h2></div></div>
    {data.collections.error && <p className="form-error" role="alert">{getSupabaseError(data.collections.error)}</p>}
    {data.collections.isPending ? <SkeletonKpiRow count={2} /> : <div className="kpi-grid">
      <Kpi label="Collected" value={formatWholeTzs(total)} tone="positive" />
      <Kpi label="Receipts recorded" value={String(rows.length)} />
    </div>}
    <article className="panel">
      <div className="panel-head"><h3>Recorded collections</h3><span className="access-note">Newest first</span></div>
      {data.collections.isPending ? <SkeletonTable columns={5} /> : rows.length === 0 ? (
        <EmptyState title="No collections yet" description="Collections recorded against a levy estimate appear here." />
      ) : (
        <div className="table-wrap"><table>
          <thead><tr><th>Recorded</th><th>Lodge</th><th>Month</th><th>Reference</th><th>Amount</th></tr></thead>
          <tbody>{rows.map((row) => {
            const assessment = assessmentById.get(row.assessment_id)
            return <tr key={row.id}>
              <td>{new Date(row.created_at).toLocaleString()}</td>
              <td>{lodgeName.get(row.lodge_id) ?? 'Lodge'}</td>
              <td>{assessment ? periodLabel(assessment.period_start) : '—'}</td>
              <td>{row.reference}</td>
              <td>{formatWholeTzs(Number(row.amount))}</td>
            </tr>
          })}</tbody>
        </table></div>
      )}
    </article>
  </>
}

export function InspectionsPage() {
  const data = useCouncilData()
  const queryClient = useQueryClient()
  const lodgeName = useMemo(() => new Map((data.lodges.data ?? []).map((lodge) => [lodge.id, lodge.name])), [data.lodges.data])
  const [recording, setRecording] = useState(false)
  const rows = data.inspections.data ?? []
  return <>
    <div className="section-heading">
      <div><p className="eyebrow">Council</p><h2>Inspections</h2></div>
      <button type="button" className="primary" onClick={() => setRecording(true)}><ClipboardCheck size={16} aria-hidden="true" /> Record inspection</button>
    </div>
    {data.inspections.error && <p className="form-error" role="alert">{getSupabaseError(data.inspections.error)}</p>}
    <article className="panel">
      <div className="panel-head"><h3>Inspection notes</h3><Building2 size={18} aria-hidden="true" /></div>
      {data.inspections.isPending ? <SkeletonTable columns={3} /> : rows.length === 0 ? (
        <EmptyState title="No inspections recorded" description="Record an inspection to keep a dated note for the lodge." />
      ) : (
        <div className="table-wrap"><table>
          <thead><tr><th>Recorded</th><th>Lodge</th><th>Notes</th></tr></thead>
          <tbody>{rows.map((row) => <tr key={row.id}>
            <td>{new Date(row.created_at).toLocaleString()}</td>
            <td>{lodgeName.get(row.lodge_id) ?? 'Lodge'}</td>
            <td>{row.notes}</td>
          </tr>)}</tbody>
        </table></div>
      )}
    </article>
    {recording && <RecordInspectionDrawer lodges={data.lodges.data ?? []} onClose={() => { setRecording(false); void queryClient.invalidateQueries({ queryKey: ['council-inspections'] }) }} />}
  </>
}

function RecordInspectionDrawer({ lodges, onClose }: { lodges: LodgeOption[]; onClose: () => void }) {
  const [lodgeId, setLodgeId] = useState(lodges[0]?.id ?? '')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy || done) return
    setError(null)
    const trimmed = notes.trim()
    if (!lodgeId) { setError('Choose a lodge.'); return }
    if (!trimmed) { setError('Write the inspection notes.'); return }
    setBusy(true)
    try {
      // create_inspection has no request id, so the button is locked after one successful attempt.
      const { error: rpcError } = await client().rpc('create_inspection', { p_lodge: lodgeId, p_notes: trimmed })
      if (rpcError) throw rpcError
      setDone(true)
    } catch (requestError) {
      setError(getSupabaseError(requestError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer eyebrow="Council" title={done ? 'Inspection recorded' : 'Record inspection'} onClose={onClose} footer={done ? (
      <button type="button" className="primary" onClick={onClose}>Done</button>
    ) : (<>
      <button type="button" className="secondary" onClick={onClose}>Cancel</button>
      <SubmitButton busy={busy} form="inspection-form" className="primary" idle="Save inspection" pending="Saving…" />
    </>)}>
      {done ? <p className="drawer-note">The inspection note is saved for this lodge.</p> : <>
        <form id="inspection-form" className="form-grid" onSubmit={(event) => void submit(event)}>
          <div className="field">
            <label htmlFor="inspection-lodge">Lodge</label>
            <select id="inspection-lodge" value={lodgeId} disabled={busy} onChange={(event) => setLodgeId(event.target.value)}>
              {lodges.map((lodge) => <option key={lodge.id} value={lodge.id}>{lodge.name}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="inspection-notes">Inspection notes</label>
            <textarea id="inspection-notes" rows={5} value={notes} disabled={busy} onChange={(event) => setNotes(event.target.value)} />
          </div>
        </form>
        {error && <p className="form-error" role="alert">{error}</p>}
      </>}
    </Drawer>
  )
}
