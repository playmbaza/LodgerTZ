import { useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { Kpi } from '../../components/Kpi'
import { EmptyState } from '../../components/EmptyState'
import { SkeletonKpiRow, SkeletonTable } from '../../components/Skeleton'
import { humanize, shortId } from '../../lib/format'

export type PermissionRow = { permission_key: string; description: string }
export type RoleGrantRow = { role: string; permission_key: string }
export type UserGrantRow = { user_id: string; permission_key: string; granted_by: string; reason: string; created_at: string }

function areaOf(key: string) {
  const first = key.split('.')[0] ?? ''
  return first.toLowerCase() === 'tra' ? 'TRA' : humanize(first)
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString()
}

export function PermissionsPage({ permissions, roles, grants, pending, error }: {
  permissions: PermissionRow[] | undefined
  roles: RoleGrantRow[] | undefined
  grants: UserGrantRow[] | undefined
  pending: boolean
  error: string | null
}) {
  const [query, setQuery] = useState('')
  const allPermissions = useMemo(() => permissions ?? [], [permissions])
  const allRoles = useMemo(() => roles ?? [], [roles])
  const allGrants = useMemo(() => grants ?? [], [grants])
  const describe = useMemo(() => new Map(allPermissions.map((row) => [row.permission_key, row.description])), [allPermissions])

  // One row per permission, with every role that holds it grouped together.
  const grouped = useMemo(() => allPermissions.map((permission) => ({
    key: permission.permission_key,
    description: permission.description,
    area: areaOf(permission.permission_key),
    roles: Array.from(new Set(allRoles.filter((row) => row.permission_key === permission.permission_key).map((row) => row.role)))
  })), [allPermissions, allRoles])

  const q = query.trim().toLowerCase()
  const visible = grouped.filter((row) => !q || row.key.toLowerCase().includes(q) || row.description.toLowerCase().includes(q) || row.area.toLowerCase().includes(q))

  return <>
    {pending
      ? <SkeletonKpiRow count={3} />
      : <div className="kpi-grid">
        <Kpi label="Permissions" value={String(allPermissions.length)} />
        <Kpi label="Roles with access" value={String(new Set(allRoles.map((row) => row.role)).size)} />
        <Kpi label="Direct grants" value={String(allGrants.length)} note={allGrants.length >= 100 ? 'Showing the latest 100' : undefined} />
      </div>}

    {error && <p className="form-error" role="alert">{error}</p>}

    <section className="panel">
      <div className="section-heading"><div><h2 className="panel-title">What each role can do</h2></div></div>
      <div className="users-toolbar">
        <label className="search-box">
          <Search size={16} aria-hidden="true" />
          <span className="sr-only">Search permissions</span>
          <input className="search-input" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search permissions" />
        </label>
      </div>
      {pending
        ? <SkeletonTable columns={3} />
        : visible.length === 0
          ? <EmptyState title="No permissions match" description="Try a different word." />
          : <div className="table-wrap"><table>
            <thead><tr><th>Area</th><th>Permission</th><th>Granted to</th></tr></thead>
            <tbody>
              {visible.map((row) => <tr key={row.key}>
                <td>{row.area}</td>
                <td><b>{row.description}</b><small><code>{row.key}</code></small></td>
                <td>{row.roles.length === 0
                  ? <span className="muted-text">No role has this yet</span>
                  : <div className="chip-row">{row.roles.map((role) => <span key={role} className="chip">{humanize(role)}</span>)}</div>}
                </td>
              </tr>)}
            </tbody>
          </table></div>}
    </section>

    <section className="panel">
      <h2 className="panel-title">Direct grants</h2>
      <p className="muted-text">Permissions given to a specific person, outside their role. Most recent first.</p>
      {pending
        ? <SkeletonTable columns={4} />
        : allGrants.length === 0
          ? <EmptyState title="No direct grants" description="Direct grants appear here when a permission is given to one person." />
          : <div className="table-wrap"><table>
            <thead><tr><th>Person</th><th>Permission</th><th>Granted by</th><th>Reason</th><th>Date</th></tr></thead>
            <tbody>
              {allGrants.map((row, index) => <tr key={`${row.user_id}-${row.permission_key}-${index}`}>
                <td><span title={row.user_id}>{shortId(row.user_id)}</span></td>
                <td>{describe.get(row.permission_key) ?? humanize(row.permission_key)}</td>
                <td><span title={row.granted_by}>{shortId(row.granted_by)}</span></td>
                <td>{row.reason}</td>
                <td>{formatDate(row.created_at)}</td>
              </tr>)}
            </tbody>
          </table></div>}
    </section>
  </>
}
