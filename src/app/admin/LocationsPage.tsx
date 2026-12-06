import { useMemo, useState } from 'react'
import { Kpi } from '../../components/Kpi'
import { EmptyState } from '../../components/EmptyState'
import { StatusPill } from '../../components/StatusPill'
import { ReasonDialog } from '../../components/ReasonDialog'
import { SubmitButton, TextField } from '../../components/FormField'
import { SkeletonKpiRow, SkeletonTable } from '../../components/Skeleton'
import { humanize } from '../../lib/format'

export type JurisdictionRow = { id: string; parent_id: string | null; level: string; name: string; code: string | null; active: boolean }
export type LodgeOption = { id: string; name: string; ward: string | null }
export type WardOption = { id: string; name: string }

const levels = ['REGION', 'DISTRICT', 'COUNCIL', 'WARD'] as const
const parentLevel: Record<string, string> = { DISTRICT: 'REGION', COUNCIL: 'DISTRICT', WARD: 'COUNCIL' }

type PendingChange = { row: JurisdictionRow; active: boolean }

export function LocationsPage({ locations, locationsPending, locationsError, lodges, wards, optionsPending, busy, onCreate, onAssignLodge, onSetActive }: {
  locations: JurisdictionRow[] | undefined
  locationsPending: boolean
  locationsError: string | null
  lodges: LodgeOption[]
  wards: WardOption[]
  optionsPending: boolean
  busy: boolean
  onCreate: (event: React.FormEvent<HTMLFormElement>) => Promise<void>
  onAssignLodge: (event: React.FormEvent<HTMLFormElement>) => Promise<void>
  onSetActive: (jurisdictionId: string, active: boolean, reason: string) => Promise<boolean>
}) {
  const rows = useMemo(() => locations ?? [], [locations])
  const byId = useMemo(() => new Map(rows.map((row) => [row.id, row])), [rows])
  const [level, setLevel] = useState<string>('REGION')
  const [pending, setPending] = useState<PendingChange | null>(null)
  const parents = rows.filter((row) => row.active && row.level === parentLevel[level])

  const countLevel = (value: string) => rows.filter((row) => row.level === value).length

  return <>
    {locationsPending
      ? <SkeletonKpiRow count={4} />
      : <div className="kpi-grid">
        <Kpi label="Regions" value={String(countLevel('REGION'))} />
        <Kpi label="Districts" value={String(countLevel('DISTRICT'))} />
        <Kpi label="Councils" value={String(countLevel('COUNCIL'))} />
        <Kpi label="Wards" value={String(countLevel('WARD'))} />
      </div>}

    <section className="panel">
      <h2 className="panel-title">Add a jurisdiction</h2>
      <form className="form-stack" onSubmit={(event) => void onCreate(event)}>
        <div className="form-grid">
          <label>Level
            <select name="level" value={level} onChange={(event) => setLevel(event.target.value)}>
              {levels.map((value) => <option key={value} value={value}>{humanize(value)}</option>)}
            </select>
          </label>
          {level !== 'REGION' && <label>Parent {humanize(parentLevel[level]).toLowerCase()}
            <select name="parent" required defaultValue="">
              <option value="" disabled>Select parent</option>
              {parents.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
            </select>
          </label>}
          <TextField name="name" label="Name" required minLength={1} maxLength={120} />
          <TextField name="code" label="Code (optional)" maxLength={120} />
          <TextField name="reason" label="Reason" required minLength={3} maxLength={500} placeholder="Why this jurisdiction is being added" />
        </div>
        <div><SubmitButton busy={busy} disabled={locationsPending} className="primary" idle="Create jurisdiction" pending="Saving…" /></div>
      </form>
    </section>

    <section className="panel">
      <h2 className="panel-title">Assign a lodge to a ward</h2>
      <p className="muted-text">A lodge is accepted only when its recorded region, district, council, and ward match the active hierarchy.</p>
      <form className="form-stack" onSubmit={(event) => void onAssignLodge(event)}>
        <div className="form-grid">
          <label>Lodge
            <select name="lodge" required defaultValue="" disabled={optionsPending}>
              <option value="" disabled>{optionsPending ? 'Loading lodges…' : 'Select lodge'}</option>
              {lodges.map((lodge) => <option key={lodge.id} value={lodge.id}>{lodge.name}{lodge.ward ? ` · ${lodge.ward}` : ''}</option>)}
            </select>
          </label>
          <label>Ward
            <select name="jurisdiction" required defaultValue="" disabled={optionsPending}>
              <option value="" disabled>{optionsPending ? 'Loading wards…' : 'Select ward'}</option>
              {wards.map((ward) => <option key={ward.id} value={ward.id}>{ward.name}</option>)}
            </select>
          </label>
          <TextField name="reason" label="Reason" required minLength={3} maxLength={500} />
        </div>
        <div><SubmitButton busy={busy} disabled={optionsPending} className="primary" idle="Assign to ward" pending="Saving…" /></div>
      </form>
    </section>

    <section className="panel">
      <h2 className="panel-title">Jurisdictions</h2>
      {locationsError && <p className="form-error" role="alert">{locationsError}</p>}
      {locationsPending
        ? <SkeletonTable columns={5} />
        : rows.length === 0
          ? <EmptyState title="No jurisdictions yet" description="Start with a region, then add districts, councils, and wards beneath it." />
          : <div className="table-wrap"><table>
            <thead><tr><th>Name</th><th>Level</th><th>Within</th><th>Code</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {rows.map((row) => <tr key={row.id}>
                <td><b>{row.name}</b></td>
                <td>{humanize(row.level)}</td>
                <td>{row.parent_id ? byId.get(row.parent_id)?.name ?? '—' : '—'}</td>
                <td>{row.code ?? '—'}</td>
                <td><StatusPill value={row.active ? 'ACTIVE' : 'INACTIVE'} /></td>
                <td><button type="button" className="secondary" disabled={busy} onClick={() => setPending({ row, active: !row.active })}>{row.active ? 'Disable' : 'Enable'}</button></td>
              </tr>)}
            </tbody>
          </table></div>}
    </section>

    {pending && <ReasonDialog
      eyebrow={humanize(pending.row.level)}
      title={pending.active ? 'Enable jurisdiction' : 'Disable jurisdiction'}
      description="The status change and your reason are recorded in the audit log."
      confirmLabel={pending.active ? 'Enable jurisdiction' : 'Disable jurisdiction'}
      busy={busy}
      onCancel={() => setPending(null)}
      onConfirm={async (reason) => {
        const saved = await onSetActive(pending.row.id, pending.active, reason)
        if (saved) setPending(null)
        return saved
      }}
    />}
  </>
}
