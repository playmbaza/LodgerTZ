import { useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { Kpi } from '../../components/Kpi'
import { Drawer } from '../../components/Drawer'
import { EmptyState } from '../../components/EmptyState'
import { StatusPill } from '../../components/StatusPill'
import { SkeletonKpiRow, SkeletonTable } from '../../components/Skeleton'
import { humanize, shortId } from '../../lib/format'

export type LodgeRow = {
  id: string
  name: string
  region: string | null
  district: string | null
  council: string | null
  ward: string | null
  tin: string | null
  license_no: string | null
  status: string | null
  jurisdiction_id: string | null
}

const PENDING_PREFIX = 'PENDING'
const INACTIVE = ['SUSPENDED', 'DISABLED', 'INACTIVE', 'CLOSED']

function location(row: LodgeRow) {
  return [row.region, row.district, row.council, row.ward].filter(Boolean).join(' · ') || '—'
}

export function LodgesPage({ rows, pending, error }: { rows: LodgeRow[] | undefined; pending: boolean; error: string | null }) {
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('ALL')
  const [selected, setSelected] = useState<LodgeRow | null>(null)
  const all = useMemo(() => rows ?? [], [rows])

  const statusOf = (row: LodgeRow) => (row.status ?? 'UNKNOWN').toUpperCase()
  const statuses = useMemo(() => Array.from(new Set(all.map(statusOf))).sort(), [all])
  const countWhere = (test: (value: string) => boolean) => all.filter((row) => test(statusOf(row))).length

  const q = query.trim().toLowerCase()
  const filtered = useMemo(() => all.filter((row) =>
    (status === 'ALL' || statusOf(row) === status) &&
    (!q || [row.name, row.tin, row.license_no].some((value) => value?.toLowerCase().includes(q)))
  ), [all, status, q])

  return (
    <>
      {pending
        ? <SkeletonKpiRow count={4} />
        : <div className="kpi-grid">
          <Kpi label="Registered lodges" value={String(all.length)} />
          <Kpi label="Active" value={String(countWhere((value) => value === 'ACTIVE'))} tone="positive" />
          <Kpi label="Pending review" value={String(countWhere((value) => value.startsWith(PENDING_PREFIX)))} tone="warning" />
          <Kpi label="Suspended or inactive" value={String(countWhere((value) => INACTIVE.includes(value)))} tone="negative" />
        </div>}

      {error && <p className="form-error" role="alert">{error}</p>}

      <section className="panel">
        <div className="users-toolbar">
          <label className="search-box">
            <Search size={16} aria-hidden="true" />
            <span className="sr-only">Search lodges</span>
            <input className="search-input" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by name, TIN, or licence" />
          </label>
          <select className="search-input status-filter" aria-label="Filter by status" value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="ALL">All statuses</option>
            {statuses.map((value) => <option key={value} value={value}>{humanize(value)}</option>)}
          </select>
        </div>

        {pending
          ? <SkeletonTable columns={4} />
          : filtered.length === 0
            ? <EmptyState
              title={all.length === 0 ? 'No lodges registered yet' : 'No lodges match these filters'}
              description={all.length === 0 ? 'Lodges appear here after an owner application is approved.' : 'Clear the search or choose another status.'}
            />
            : <div className="table-wrap"><table>
              <thead><tr><th>Business</th><th>TIN</th><th>Location</th><th>Status</th></tr></thead>
              <tbody>
                {filtered.map((row) => <tr key={row.id}>
                  <td><button type="button" className="row-link" onClick={() => setSelected(row)}>{row.name}</button><small>{row.license_no ? `Licence ${row.license_no}` : 'No licence number'}</small></td>
                  <td>{row.tin ?? '—'}</td>
                  <td>{location(row)}</td>
                  <td><StatusPill value={row.status} /></td>
                </tr>)}
              </tbody>
            </table></div>}
      </section>

      {selected && <Drawer
        eyebrow="Lodge"
        title={selected.name}
        onClose={() => setSelected(null)}
      >
        <dl className="detail-list">
          <div><dt>Status</dt><dd><StatusPill value={selected.status} /></dd></div>
          <div><dt>TIN</dt><dd>{selected.tin ?? 'Not recorded'}</dd></div>
          <div><dt>Licence number</dt><dd>{selected.license_no ?? 'Not recorded'}</dd></div>
          <div><dt>Region</dt><dd>{selected.region ?? '—'}</dd></div>
          <div><dt>District</dt><dd>{selected.district ?? '—'}</dd></div>
          <div><dt>Council</dt><dd>{selected.council ?? '—'}</dd></div>
          <div><dt>Ward</dt><dd>{selected.ward ?? '—'}</dd></div>
          <div><dt>Jurisdiction</dt><dd title={selected.jurisdiction_id ?? undefined}>{shortId(selected.jurisdiction_id)}</dd></div>
        </dl>
      </Drawer>}
    </>
  )
}
