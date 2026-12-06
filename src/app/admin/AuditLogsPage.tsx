import { useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { Kpi } from '../../components/Kpi'
import { EmptyState } from '../../components/EmptyState'
import { SkeletonKpiRow, SkeletonTable } from '../../components/Skeleton'
import { humanize, shortId, targetLabel } from '../../lib/format'

export type AuditRow = {
  id: string
  actor_id: string | null
  action: string
  target_type: string | null
  target_id: string | null
  reason: string | null
  details: unknown
  created_at: string | null
}

function formatDateTime(value: string | null) {
  return value ? new Date(value).toLocaleString() : '—'
}

export function AuditLogsPage({ entries, pending, error }: {
  entries: AuditRow[] | undefined
  pending: boolean
  error: string | null
}) {
  const rows = useMemo(() => entries ?? [], [entries])
  const [query, setQuery] = useState('')
  const [action, setAction] = useState('ALL')

  const actions = useMemo(() => Array.from(new Set(rows.map((row) => row.action))).sort(), [rows])
  const actors = useMemo(() => new Set(rows.map((row) => row.actor_id).filter(Boolean)).size, [rows])
  const q = query.trim().toLowerCase()
  const filtered = useMemo(() => rows.filter((row) =>
    (action === 'ALL' || row.action === action) &&
    (!q || [row.action, row.reason, row.target_type, row.target_id, row.actor_id].some((value) => value?.toLowerCase().includes(q)))
  ), [rows, action, q])

  return <>
    {pending
      ? <SkeletonKpiRow count={3} />
      : <div className="kpi-grid">
        <Kpi label="Recent entries" value={String(rows.length)} note={rows.length >= 100 ? 'Showing the latest 100' : undefined} />
        <Kpi label="People involved" value={String(actors)} />
        <Kpi label="Kinds of change" value={String(actions.length)} />
      </div>}

    <section className="panel">
      <div className="section-heading"><div><h2 className="panel-title">Activity</h2><p className="muted-text">Administrative actions, newest first.</p></div></div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="users-toolbar">
        <label className="search-box">
          <Search size={16} aria-hidden="true" />
          <span className="sr-only">Search activity</span>
          <input className="search-input" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by action, reason, or ID" />
        </label>
        <select className="search-input status-filter" aria-label="Filter by action" value={action} onChange={(event) => setAction(event.target.value)}>
          <option value="ALL">All actions</option>
          {actions.map((value) => <option key={value} value={value}>{humanize(value)}</option>)}
        </select>
      </div>

      {pending
        ? <SkeletonTable columns={5} />
        : filtered.length === 0
          ? <EmptyState
            title={rows.length === 0 ? 'No activity recorded yet' : 'No activity matches these filters'}
            description={rows.length === 0 ? 'Administrative actions appear here as they happen.' : 'Clear the search or choose another action.'}
          />
          : <div className="table-wrap"><table>
            <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Target</th><th>Reason</th></tr></thead>
            <tbody>
              {filtered.map((row) => <tr key={row.id}>
                <td>{formatDateTime(row.created_at)}</td>
                <td>{row.actor_id ? <span title={row.actor_id}>{shortId(row.actor_id)}</span> : 'System'}</td>
                <td><b>{humanize(row.action)}</b></td>
                <td>{targetLabel(row.target_type, row.target_id)}</td>
                <td>{row.reason ?? '—'}</td>
              </tr>)}
            </tbody>
          </table></div>}
    </section>
  </>
}
