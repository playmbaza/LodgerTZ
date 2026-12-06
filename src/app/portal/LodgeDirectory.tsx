import { useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { Kpi } from '../../components/Kpi'
import { EmptyState } from '../../components/EmptyState'
import { SkeletonKpiRow, SkeletonTable } from '../../components/Skeleton'

export type DirectoryLodge = {
  id: string
  name: string
  region: string | null
  district: string | null
  council: string | null
  ward: string | null
  tin: string | null
  vrn: string | null
  license_no: string | null
}

/** Read-only directory of the lodges a council or TRA officer is authorised to see. */
export function LodgeDirectory({ title, noun, lodges, pending, error }: {
  title: string
  noun: 'lodges' | 'taxpayers'
  lodges: DirectoryLodge[] | undefined
  pending: boolean
  error: string | null
}) {
  const rows = useMemo(() => lodges ?? [], [lodges])
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const filtered = useMemo(() => rows.filter((row) =>
    !q || [row.name, row.tin, row.vrn, row.license_no].some((value) => value?.toLowerCase().includes(q))
  ), [rows, q])

  return <>
    {pending
      ? <SkeletonKpiRow count={2} />
      : <div className="kpi-grid">
        <Kpi label={noun === 'lodges' ? 'Authorised lodges' : 'Taxpayers'} value={String(rows.length)} />
        <Kpi label="With a TIN" value={String(rows.filter((row) => row.tin).length)} />
      </div>}

    {error && <p className="form-error" role="alert">{error}</p>}

    <section className="panel">
      <div className="section-heading"><div><h2 className="panel-title">{title}</h2></div></div>
      <div className="users-toolbar">
        <label className="search-box">
          <Search size={16} aria-hidden="true" />
          <span className="sr-only">Search</span>
          <input className="search-input" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by name, TIN, VRN, or licence" />
        </label>
      </div>
      {pending
        ? <SkeletonTable columns={4} />
        : filtered.length === 0
          ? <EmptyState
            title={rows.length === 0 ? `No ${noun} in your area yet` : 'No matches'}
            description={rows.length === 0 ? 'Records appear here once they are registered for your jurisdiction.' : 'Clear the search to see everything.'}
          />
          : <div className="table-wrap"><table>
            <thead><tr><th>Business</th><th>TIN</th><th>Location</th><th>Licence</th></tr></thead>
            <tbody>
              {filtered.map((row) => <tr key={row.id}>
                <td><b>{row.name}</b>{row.vrn && <small>VRN {row.vrn}</small>}</td>
                <td>{row.tin ?? '—'}</td>
                <td>{[row.ward, row.council].filter(Boolean).join(' · ') || '—'}</td>
                <td>{row.license_no ?? '—'}</td>
              </tr>)}
            </tbody>
          </table></div>}
    </section>
  </>
}
