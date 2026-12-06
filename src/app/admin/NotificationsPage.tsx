import { useMemo, useState } from 'react'
import { Kpi } from '../../components/Kpi'
import { EmptyState } from '../../components/EmptyState'
import { StatusPill } from '../../components/StatusPill'
import { SubmitButton, TextField } from '../../components/FormField'
import { SkeletonKpiRow, SkeletonTable } from '../../components/Skeleton'
import { humanize } from '../../lib/format'

export type AnnouncementRow = {
  id: string
  title: string
  body: string
  audience: string
  active: boolean
  starts_at: string | null
  ends_at: string | null
  created_at: string | null
}

const audiences = [
  { value: 'ALL', label: 'All users' },
  { value: 'LODGE_OWNER', label: 'Lodge owners' },
  { value: 'RECEPTIONIST', label: 'Receptionists' },
  { value: 'COUNCIL_OFFICER', label: 'Council officers' },
  { value: 'TRA_OFFICER', label: 'TRA officers' }
]

function audienceLabel(value: string) {
  return audiences.find((item) => item.value === value)?.label ?? humanize(value)
}

function formatDate(value: string | null) {
  return value ? new Date(value).toLocaleString() : '—'
}

/** Live, scheduled, ended, or inactive, based on the flag and the dates. */
function stateOf(row: AnnouncementRow, now: number) {
  if (!row.active) return 'INACTIVE'
  if (row.starts_at && new Date(row.starts_at).getTime() > now) return 'SCHEDULED'
  if (row.ends_at && new Date(row.ends_at).getTime() < now) return 'ENDED'
  return 'LIVE'
}

export function NotificationsPage({ announcements, pending, error, busy, onPublish }: {
  announcements: AnnouncementRow[] | undefined
  pending: boolean
  error: string | null
  busy: boolean
  onPublish: (event: React.FormEvent<HTMLFormElement>) => Promise<void>
}) {
  const rows = useMemo(() => announcements ?? [], [announcements])
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [audience, setAudience] = useState('ALL')
  const now = Date.now()
  const live = rows.filter((row) => stateOf(row, now) === 'LIVE').length
  const scheduled = rows.filter((row) => stateOf(row, now) === 'SCHEDULED').length

  return <>
    {pending
      ? <SkeletonKpiRow count={3} />
      : <div className="kpi-grid">
        <Kpi label="Published" value={String(rows.length)} />
        <Kpi label="Live now" value={String(live)} tone="positive" />
        <Kpi label="Scheduled" value={String(scheduled)} />
      </div>}

    <section className="panel">
      <h2 className="panel-title">Publish an announcement</h2>
      <div className="compose-grid">
        <form className="form-stack" onSubmit={(event) => void onPublish(event)} noValidate>
          <TextField name="title" label="Title" required maxLength={200} value={title} onChange={(event) => setTitle(event.target.value)} />
          <label>Audience
            <select name="audience" value={audience} onChange={(event) => setAudience(event.target.value)}>
              {audiences.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </label>
          <label>Message
            <textarea name="body" required maxLength={5000} rows={5} value={body} onChange={(event) => setBody(event.target.value)} placeholder="What do people need to know?" />
          </label>
          <TextField name="reason" label="Reason" required minLength={3} maxLength={500} placeholder="Why this is being published" />
          <div><SubmitButton busy={busy} className="primary" idle="Publish announcement" pending="Publishing…" /></div>
        </form>

        <aside className="preview-card" aria-label="Preview">
          <p className="eyebrow">Preview</p>
          <p className="preview-title">{title.trim() || 'Your title'}</p>
          <span className="chip">{audienceLabel(audience)}</span>
          <p className="preview-body">{body.trim() || 'Your message will appear here.'}</p>
        </aside>
      </div>
    </section>

    <section className="panel">
      <h2 className="panel-title">Published</h2>
      {error && <p className="form-error" role="alert">{error}</p>}
      {pending
        ? <SkeletonTable columns={5} />
        : rows.length === 0
          ? <EmptyState title="Nothing published yet" description="Announcements you publish appear here with their status." />
          : <div className="table-wrap"><table>
            <thead><tr><th>Announcement</th><th>Audience</th><th>Status</th><th>Starts</th><th>Ends</th></tr></thead>
            <tbody>
              {rows.map((row) => <tr key={row.id}>
                <td><b>{row.title}</b><small>{row.body.length > 90 ? `${row.body.slice(0, 90)}…` : row.body}</small></td>
                <td>{audienceLabel(row.audience)}</td>
                <td><StatusPill value={stateOf(row, now)} /></td>
                <td>{formatDate(row.starts_at)}</td>
                <td>{formatDate(row.ends_at)}</td>
              </tr>)}
            </tbody>
          </table></div>}
    </section>
  </>
}
