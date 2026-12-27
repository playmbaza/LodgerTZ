import { tr, useUiLanguage } from "../lib/i18n"
import type { CSSProperties } from 'react'
import { Brand } from './Brand'

type SkeletonProps = {
  width?: CSSProperties['width']
  height?: CSSProperties['height']
  radius?: CSSProperties['borderRadius']
  className?: string
}

/** Base block. Give it the same size as the content it stands in for. */
export function Skeleton({ width = '100%', height = 14, radius, className = '' }: SkeletonProps) {
  useUiLanguage()
  return <span aria-hidden="true" className={`skeleton ${className}`} style={{ display: 'block', width, height, borderRadius: radius }} />
}

export function SkeletonKpiRow({ count = 3 }: { count?: number }) {
  useUiLanguage()
  return (
    <div className="kpi-grid" role="status" aria-label={tr("Loading")}>
      {Array.from({ length: count }, (_, i) => (
        <article key={i} className="kpi">
          <Skeleton width="45%" height={10} />
          <div style={{ marginTop: 12 }}><Skeleton width="60%" height={22} /></div>
          <div style={{ marginTop: 10 }}><Skeleton width={56} height={18} radius={999} /></div>
        </article>
      ))}
    </div>
  )
}

export function SkeletonTable({ rows = 5, columns = 4 }: { rows?: number; columns?: number }) {
  useUiLanguage()
  return (
    <div className="table-wrap" role="status" aria-label={tr("Loading")}>
      <table aria-hidden="true">
        <tbody>
          {Array.from({ length: rows }, (_, r) => (
            <tr key={r}>
              {Array.from({ length: columns }, (_, c) => (
                <td key={c}><Skeleton width={c === 0 ? '70%' : '50%'} height={12} /></td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function SkeletonCard({ lines = 3 }: { lines?: number }) {
  useUiLanguage()
  return (
    <section className="panel" role="status" aria-label={tr("Loading")}>
      <Skeleton width="30%" height={14} />
      <div style={{ display: 'grid', gap: 10, marginTop: 16 }}>
        {Array.from({ length: lines }, (_, i) => <Skeleton key={i} width={i === lines - 1 ? '55%' : '100%'} height={12} />)}
      </div>
    </section>
  )
}

/** Matches the authenticated shell so the page does not jump when the session resolves. */
export function ShellSkeleton() {
  useUiLanguage()
  return (
    <div className="app-shell" role="status" aria-label={tr("Loading workspace")}>
      <aside className="sidebar" aria-hidden="true">
        <div className="sidebar-brand"><Brand /></div>
        <div style={{ display: 'grid', gap: 6 }}>
          {Array.from({ length: 7 }, (_, i) => <Skeleton key={i} height={34} radius={8} />)}
        </div>
      </aside>
      <main className="workspace" aria-hidden="true">
        <header className="topbar">
          <div style={{ flex: 1, display: 'grid', gap: 8 }}>
            <Skeleton width={90} height={10} />
            <Skeleton width={220} height={20} />
          </div>
        </header>
        <SkeletonKpiRow />
        <div style={{ marginTop: 16 }}><SkeletonTable /></div>
      </main>
    </div>
  )
}

export function SkeletonRoomGrid({ count = 6 }: { count?: number }) {
  useUiLanguage()
  return (
    <div className="room-grid" role="status" aria-label={tr("Loading rooms")}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="room-card" aria-hidden="true">
          <div className="room-card-head">
            <Skeleton width={40} height={20} />
            <Skeleton width={64} height={18} radius={999} />
          </div>
          <div style={{ marginTop: 14 }}><Skeleton width="45%" height={10} /></div>
          <div style={{ marginTop: 6 }}><Skeleton width="70%" height={14} /></div>
          <div style={{ marginTop: 12 }}><Skeleton height={32} radius={8} /></div>
        </div>
      ))}
    </div>
  )
}
