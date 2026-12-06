import { useMemo, useState } from 'react'
import { Kpi } from '../../components/Kpi'
import { EmptyState } from '../../components/EmptyState'
import { StatusPill } from '../../components/StatusPill'
import { SkeletonKpiRow, SkeletonTable } from '../../components/Skeleton'
import { humanize, shortId } from '../../lib/format'

export type IntegrationEventRow = {
  id: string
  lodge_id: string | null
  provider: string
  status: string
  created_at: string | null
}

const SUCCESS = ['SUCCESS', 'SUCCEEDED', 'COMPLETED', 'DELIVERED', 'RECEIVED', 'OK']
const FAILURE = ['FAILED', 'ERROR', 'REJECTED', 'TIMEOUT']

function formatDateTime(value: string | null) {
  return value ? new Date(value).toLocaleString() : '—'
}

export function IntegrationsPage({ events, pending, error }: {
  events: IntegrationEventRow[] | undefined
  pending: boolean
  error: string | null
}) {
  const rows = useMemo(() => events ?? [], [events])
  const [provider, setProvider] = useState('ALL')
  const [status, setStatus] = useState('ALL')

  const providers = useMemo(() => Array.from(new Set(rows.map((row) => row.provider))).sort(), [rows])
  const statuses = useMemo(() => Array.from(new Set(rows.map((row) => row.status))).sort(), [rows])
  const filtered = useMemo(() => rows.filter((row) =>
    (provider === 'ALL' || row.provider === provider) && (status === 'ALL' || row.status === status)
  ), [rows, provider, status])

  const failures = rows.filter((row) => FAILURE.includes(row.status.toUpperCase())).length
  const successes = rows.filter((row) => SUCCESS.includes(row.status.toUpperCase())).length

  return <>
    {pending
      ? <SkeletonKpiRow count={3} />
      : <div className="kpi-grid">
        <Kpi label="Recent events" value={String(rows.length)} note={rows.length >= 100 ? 'Showing the latest 100' : undefined} />
        <Kpi label="Successful" value={String(successes)} tone="positive" />
        <Kpi label="Failed" value={String(failures)} tone={failures > 0 ? 'negative' : 'neutral'} />
      </div>}

    <section className="panel">
      <div className="section-heading"><div><h2 className="panel-title">Integration events</h2></div></div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="users-toolbar">
        <select className="search-input status-filter" aria-label="Filter by provider" value={provider} onChange={(event) => setProvider(event.target.value)}>
          <option value="ALL">All providers</option>
          {providers.map((value) => <option key={value} value={value}>{humanize(value)}</option>)}
        </select>
        <select className="search-input status-filter" aria-label="Filter by status" value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="ALL">All statuses</option>
          {statuses.map((value) => <option key={value} value={value}>{humanize(value)}</option>)}
        </select>
      </div>

      {pending
        ? <SkeletonTable columns={4} />
        : filtered.length === 0
          ? <EmptyState
            title={rows.length === 0 ? 'No integration events yet' : 'No events match these filters'}
            description={rows.length === 0 ? 'Events appear here when a connected service reports back.' : 'Choose another provider or status.'}
          />
          : <div className="table-wrap"><table>
            <thead><tr><th>Provider</th><th>Status</th><th>Lodge</th><th>Recorded</th></tr></thead>
            <tbody>
              {filtered.map((row) => <tr key={row.id}>
                <td><b>{humanize(row.provider)}</b></td>
                <td><StatusPill value={row.status} /></td>
                <td>{row.lodge_id ? <span title={row.lodge_id}>{shortId(row.lodge_id)}</span> : '—'}</td>
                <td>{formatDateTime(row.created_at)}</td>
              </tr>)}
            </tbody>
          </table></div>}
    </section>
  </>
}
