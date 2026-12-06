import { useMemo, useState } from 'react'
import { Kpi } from '../../components/Kpi'
import { EmptyState } from '../../components/EmptyState'
import { StatusPill } from '../../components/StatusPill'
import { ReasonDialog } from '../../components/ReasonDialog'
import { SubmitButton, TextField } from '../../components/FormField'
import { SkeletonKpiRow, SkeletonTable } from '../../components/Skeleton'
import { shortId } from '../../lib/format'

export type TraOfficeRow = { id: string; name: string; region: string; district: string | null; active: boolean }
export type TraAssignmentRow = { user_id: string; office_id: string; jurisdiction_id: string | null; employee_number: string | null; job_title: string | null; verified_at: string | null; active: boolean }
export type RegionOption = { id: string; name: string; districts?: { id: string; name: string }[] }

function formatDate(value: string | null) {
  return value ? new Date(value).toLocaleDateString() : '—'
}

type PendingChange = { office: TraOfficeRow; active: boolean }

export function TraPage({ offices, officesPending, officesError, assignments, assignmentsPending, assignmentsError, regions, regionsPending, busy, onCreate, onSetActive }: {
  offices: TraOfficeRow[] | undefined
  officesPending: boolean
  officesError: string | null
  assignments: TraAssignmentRow[] | undefined
  assignmentsPending: boolean
  assignmentsError: string | null
  regions: RegionOption[]
  regionsPending: boolean
  busy: boolean
  onCreate: (event: React.FormEvent<HTMLFormElement>) => Promise<void>
  onSetActive: (officeId: string, active: boolean, reason: string) => Promise<boolean>
}) {
  const rows = useMemo(() => offices ?? [], [offices])
  const [selectedRegion, setSelectedRegion] = useState('')
  const [district, setDistrict] = useState('')
  const [pending, setPending] = useState<PendingChange | null>(null)

  return <>
    {officesPending
      ? <SkeletonKpiRow count={3} />
      : <div className="kpi-grid">
        <Kpi label="TRA offices" value={String(rows.length)} />
        <Kpi label="Active offices" value={String(rows.filter((row) => row.active).length)} tone="positive" />
        <Kpi label="Officer assignments" value={String((assignments ?? []).length)} />
      </div>}

    <section className="panel">
      <h2 className="panel-title">Add a TRA office</h2>
      <p className="muted-text">New offices start inactive. Enable one after checking the details.</p>
      <form className="form-stack" onSubmit={(event) => void onCreate(event)}>
        <div className="form-grid">
          <TextField name="name" label="Office name" required minLength={2} maxLength={200} />
          <label>Region
            <select name="region" required value={selectedRegion} onChange={event => { setSelectedRegion(event.currentTarget.value); setDistrict('') }} disabled={regionsPending}>
              <option value="" disabled>{regionsPending ? 'Loading regions…' : 'Select region'}</option>
              {regions.map((region) => <option key={region.id} value={region.name}>{region.name}</option>)}
            </select>
          </label>
          <label>District (optional)<select name="district" value={district} disabled={!selectedRegion || regionsPending} onChange={event => setDistrict(event.currentTarget.value)}><option value="">All districts / region-wide</option>{(regions.find(region => region.name === selectedRegion)?.districts ?? []).map(row => <option key={row.id} value={row.name}>{row.name}</option>)}</select></label>
          <TextField name="reason" label="Reason" required minLength={3} maxLength={500} placeholder="Why this office is being added" />
        </div>
        <div><SubmitButton busy={busy} disabled={regionsPending} className="primary" idle="Create office" pending="Saving…" /></div>
      </form>
    </section>

    <section className="panel">
      <h2 className="panel-title">Offices</h2>
      {officesError && <p className="form-error" role="alert">{officesError}</p>}
      {officesPending
        ? <SkeletonTable columns={5} />
        : rows.length === 0
          ? <EmptyState title="No offices yet" description="Add an office above. It stays inactive until you enable it." />
          : <div className="table-wrap"><table>
            <thead><tr><th>Office</th><th>Region</th><th>District</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {rows.map((row) => <tr key={row.id}>
                <td><b>{row.name}</b></td>
                <td>{row.region}</td>
                <td>{row.district ?? '—'}</td>
                <td><StatusPill value={row.active ? 'ACTIVE' : 'INACTIVE'} /></td>
                <td><button type="button" className="secondary" disabled={busy} onClick={() => setPending({ office: row, active: !row.active })}>{row.active ? 'Disable' : 'Enable'}</button></td>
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
          ? <EmptyState title="No TRA officers assigned" description="Officers appear here once they are invited to an office." />
          : <div className="table-wrap"><table>
            <thead><tr><th>Officer</th><th>Office</th><th>Employee no.</th><th>Job title</th><th>Verified</th><th>Status</th></tr></thead>
            <tbody>
              {(assignments ?? []).map((row) => <tr key={row.user_id + row.office_id}>
                <td><span title={row.user_id}>{shortId(row.user_id)}</span></td>
                <td><span title={row.office_id}>{shortId(row.office_id)}</span></td>
                <td>{row.employee_number ?? '—'}</td>
                <td>{row.job_title ?? '—'}</td>
                <td>{formatDate(row.verified_at)}</td>
                <td><StatusPill value={row.active ? 'ACTIVE' : 'INACTIVE'} /></td>
              </tr>)}
            </tbody>
          </table></div>}
    </section>

    {pending && <ReasonDialog
      eyebrow={pending.office.name}
      title={pending.active ? 'Enable office' : 'Disable office'}
      description="The status change and your reason are recorded in the audit log."
      confirmLabel={pending.active ? 'Enable office' : 'Disable office'}
      busy={busy}
      onCancel={() => setPending(null)}
      onConfirm={async (reason) => {
        const saved = await onSetActive(pending.office.id, pending.active, reason)
        if (saved) setPending(null)
        return saved
      }}
    />}
  </>
}
