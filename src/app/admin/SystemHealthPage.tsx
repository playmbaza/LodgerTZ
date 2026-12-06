import { useMemo, useState } from 'react'
import { Kpi } from '../../components/Kpi'
import { Drawer } from '../../components/Drawer'
import { EmptyState } from '../../components/EmptyState'
import { StatusPill } from '../../components/StatusPill'
import { SkeletonKpiRow, SkeletonTable } from '../../components/Skeleton'
import { formatSettingValue, humanize } from '../../lib/format'

export type HealthEventRow = {
  id: string
  component: string
  component_name: string | null
  status: string
  details: unknown
  checked_at: string | null
}

export type HealthSummary = { database_health: string; edge_function_health: unknown[] }

function formatDateTime(value: string | null) {
  return value ? new Date(value).toLocaleString() : '—'
}

function summarize(details: unknown): string {
  if (details === null || details === undefined) return '—'
  if (typeof details === 'string') return details.length > 80 ? `${details.slice(0, 80)}…` : details
  if (typeof details === 'object' && !Array.isArray(details)) {
    const entries = Object.entries(details as Record<string, unknown>)
    if (entries.length === 0) return '—'
    const message = entries.find(([key]) => key === 'message')
    if (message && typeof message[1] === 'string') return message[1]
    return `${entries.length} detail${entries.length === 1 ? '' : 's'}`
  }
  return formatSettingValue(details)
}

export function SystemHealthPage({ summary, events, pending, error }: {
  summary: HealthSummary | undefined
  events: HealthEventRow[] | undefined
  pending: boolean
  error: string | null
}) {
  const rows = useMemo(() => events ?? [], [events])
  const [status, setStatus] = useState('ALL')
  const [selected, setSelected] = useState<HealthEventRow | null>(null)
  const statuses = useMemo(() => Array.from(new Set(rows.map((row) => row.status))).sort(), [rows])
  const filtered = useMemo(() => rows.filter((row) => status === 'ALL' || row.status === status), [rows, status])

  const edgeReporting = (summary?.edge_function_health.length ?? 0) > 0
  const dbStatus = summary?.database_health ?? 'UNKNOWN'

  return <>
    {pending
      ? <SkeletonKpiRow count={3} />
      : <div className="kpi-grid">
        <Kpi
          label="Database"
          value={summary ? humanize(dbStatus) : 'Unknown'}
          delta={summary ? (dbStatus.toLowerCase() === 'ok' ? 'Healthy' : 'Needs attention') : undefined}
          tone={summary ? (dbStatus.toLowerCase() === 'ok' ? 'positive' : 'warning') : 'neutral'}
        />
        <Kpi
          label="Edge functions"
          value={edgeReporting ? 'Reporting' : 'Not reporting'}
          delta={edgeReporting ? 'Live' : 'Unknown'}
          tone={edgeReporting ? 'positive' : 'warning'}
          note={edgeReporting ? undefined : 'No recent heartbeat yet. Unknown is not the same as unhealthy.'}
        />
        <Kpi label="Recent checks" value={String(rows.length)} />
      </div>}

    <section className="panel">
      <div className="section-heading"><div><h2 className="panel-title">Recent checks</h2></div></div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="users-toolbar">
        <select className="search-input status-filter" aria-label="Filter by status" value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="ALL">All statuses</option>
          {statuses.map((value) => <option key={value} value={value}>{humanize(value)}</option>)}
        </select>
      </div>
      {pending
        ? <SkeletonTable columns={5} />
        : filtered.length === 0
          ? <EmptyState
            title={rows.length === 0 ? 'No checks recorded yet' : 'No checks match this status'}
            description={rows.length === 0 ? 'Health checks appear here once a service reports in.' : 'Choose another status.'}
          />
          : <div className="table-wrap"><table>
            <thead><tr><th>Checked</th><th>Component</th><th>Name</th><th>Status</th><th>Summary</th></tr></thead>
            <tbody>
              {filtered.map((row) => <tr key={row.id}>
                <td>{formatDateTime(row.checked_at)}</td>
                <td>{humanize(row.component)}</td>
                <td>{row.component_name ?? '—'}</td>
                <td><StatusPill value={row.status} /></td>
                <td><button type="button" className="row-link" onClick={() => setSelected(row)}>{summarize(row.details)}</button></td>
              </tr>)}
            </tbody>
          </table></div>}
    </section>

    {selected && <Drawer eyebrow={humanize(selected.component)} title={selected.component_name ?? 'Health check'} onClose={() => setSelected(null)}>
      <dl className="detail-list">
        <div><dt>Status</dt><dd><StatusPill value={selected.status} /></dd></div>
        <div><dt>Checked</dt><dd>{formatDateTime(selected.checked_at)}</dd></div>
        {(typeof selected.details === 'object' && selected.details !== null && !Array.isArray(selected.details)
          ? Object.entries(selected.details as Record<string, unknown>)
          : [['details', selected.details]] as [string, unknown][]
        ).map(([key, value]) => <div key={key}><dt>{humanize(key)}</dt><dd>{typeof value === 'object' && value !== null ? 'Custom details' : formatSettingValue(value)}</dd></div>)}
      </dl>
    </Drawer>}
  </>
}
