import { useMemo, useState } from 'react'
import { JurisdictionFields } from '../../components/JurisdictionFields'
import { Kpi } from '../../components/Kpi'
import { EmptyState } from '../../components/EmptyState'
import { StatusPill } from '../../components/StatusPill'
import { ReasonDialog } from '../../components/ReasonDialog'
import { SubmitButton, TextField } from '../../components/FormField'
import { SkeletonKpiRow, SkeletonTable } from '../../components/Skeleton'
import { humanize, shortId } from '../../lib/format'

export type InstitutionRow = { id: string; name: string; institution_type: string; verified: boolean; active: boolean }
export type OfficerAssignmentRow = { user_id: string; institution_id: string; jurisdiction_id: string | null; employee_number: string | null; job_title: string | null; verified_at: string | null; active: boolean }

const institutionTypes = ['REGIONAL', 'DISTRICT', 'COUNCIL', 'WARD', 'OTHER']

function formatDate(value: string | null) {
  return value ? new Date(value).toLocaleDateString() : '—'
}

type PendingChange = { institution: InstitutionRow; verified: boolean; active: boolean }

export function GovernmentPage({ jurisdictions, institutions, institutionsPending, institutionsError, assignments, assignmentsPending, assignmentsError, busy, onCreate, onSetStatus }: {
  jurisdictions: { id: string; parent_id: string | null; level: string; name: string }[]
  institutions: InstitutionRow[] | undefined
  institutionsPending: boolean
  institutionsError: string | null
  assignments: OfficerAssignmentRow[] | undefined
  assignmentsPending: boolean
  assignmentsError: string | null
  busy: boolean
  onCreate: (event: React.FormEvent<HTMLFormElement>) => Promise<void>
  onSetStatus: (institutionId: string, verified: boolean, active: boolean, reason: string) => Promise<boolean>
}) {
  const [type, setType] = useState('COUNCIL')
  const [location, setLocation] = useState({ region: '', district: '', council: '', ward: '' })
  const depth = ({ REGIONAL: 1, DISTRICT: 2, COUNCIL: 3, WARD: 4, OTHER: 1 } as Record<string, number>)[type] ?? 1
  const rows = useMemo(() => institutions ?? [], [institutions])
  const [pending, setPending] = useState<PendingChange | null>(null)

  return <>
    {institutionsPending
      ? <SkeletonKpiRow count={3} />
      : <div className="kpi-grid">
        <Kpi label="Institutions" value={String(rows.length)} />
        <Kpi label="Verified" value={String(rows.filter((row) => row.verified).length)} tone="positive" />
        <Kpi label="Active" value={String(rows.filter((row) => row.active).length)} />
      </div>}

    <section className="panel">
      <h2 className="panel-title">Register an institution</h2>
      <form className="form-stack" onSubmit={(event) => void onCreate(event)}>
        <div className="form-grid">
          <TextField name="name" label="Institution name" required minLength={2} maxLength={200} />
          <label>Institution type
            <select name="type" value={type} onChange={event => { setType(event.target.value); setLocation({ region: '', district: '', council: '', ward: '' }) }}>
              {institutionTypes.map((type) => <option key={type} value={type}>{humanize(type)}</option>)}
            </select>
          </label>
          <JurisdictionFields rows={jurisdictions} value={location} onChange={setLocation} depth={depth} />
          <TextField name="reason" label="Reason" required minLength={3} maxLength={500} placeholder="Why this institution is being registered" />
        </div>
        <div><SubmitButton busy={busy} className="primary" idle="Register for verification" pending="Saving…" /></div>
      </form>
    </section>

    <section className="panel">
      <h2 className="panel-title">Institutions</h2>
      {institutionsError && <p className="form-error" role="alert">{institutionsError}</p>}
      {institutionsPending
        ? <SkeletonTable columns={5} />
        : rows.length === 0
          ? <EmptyState title="No institutions registered" description="Register an institution above to start verification." />
          : <div className="table-wrap"><table>
            <thead><tr><th>Institution</th><th>Type</th><th>Verification</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {rows.map((row) => <tr key={row.id}>
                <td><b>{row.name}</b></td>
                <td>{humanize(row.institution_type)}</td>
                <td><StatusPill value={row.verified ? 'VERIFIED' : 'PENDING'} /></td>
                <td><StatusPill value={row.active ? 'ACTIVE' : 'INACTIVE'} /></td>
                <td>{row.active
                  ? <button type="button" className="secondary" disabled={busy} onClick={() => setPending({ institution: row, verified: row.verified, active: false })}>Disable</button>
                  : <button type="button" className="secondary" disabled={busy} onClick={() => setPending({ institution: row, verified: true, active: true })}>Verify and enable</button>}</td>
              </tr>)}
            </tbody>
          </table></div>}
    </section>

    <section className="panel">
      <h2 className="panel-title">Officer assignments</h2>
      {assignmentsError && <p className="form-error" role="alert">{assignmentsError}</p>}
      {assignmentsPending
        ? <SkeletonTable columns={6} />
        : (assignments ?? []).length === 0
          ? <EmptyState title="No officers assigned" description="Officers appear here once they are invited to an institution." />
          : <div className="table-wrap"><table>
            <thead><tr><th>Officer</th><th>Institution</th><th>Employee no.</th><th>Job title</th><th>Verified</th><th>Status</th></tr></thead>
            <tbody>
              {(assignments ?? []).map((row) => <tr key={row.user_id + row.institution_id}>
                <td><span title={row.user_id}>{shortId(row.user_id)}</span></td>
                <td><span title={row.institution_id}>{shortId(row.institution_id)}</span></td>
                <td>{row.employee_number ?? '—'}</td>
                <td>{row.job_title ?? '—'}</td>
                <td>{formatDate(row.verified_at)}</td>
                <td><StatusPill value={row.active ? 'ACTIVE' : 'INACTIVE'} /></td>
              </tr>)}
            </tbody>
          </table></div>}
    </section>

    {pending && <ReasonDialog
      eyebrow={pending.institution.name}
      title={pending.active ? 'Verify and enable institution' : 'Disable institution'}
      description={pending.active ? 'This institution will be verified and enabled for officer assignments.' : 'The status change and your reason are recorded in the audit log.'}
      confirmLabel={pending.active ? 'Verify and enable' : 'Disable institution'}
      busy={busy}
      onCancel={() => setPending(null)}
      onConfirm={async (reason) => {
        const saved = await onSetStatus(pending.institution.id, pending.verified, pending.active, reason)
        if (saved) setPending(null)
        return saved
      }}
    />}
  </>
}
