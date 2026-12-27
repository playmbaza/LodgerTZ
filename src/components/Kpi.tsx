import { tr, useUiLanguage } from "../lib/i18n"
import type { ReactNode } from 'react'

export type KpiTone = 'neutral' | 'positive' | 'negative' | 'warning'

/** Metric card: muted label, tabular value, optional delta pill and note. */
export function Kpi({ label, value, delta, tone = 'neutral', note }: {
  label: string
  value: string
  delta?: string
  tone?: KpiTone
  note?: ReactNode
}) {
  useUiLanguage()
  return (
    <article className="kpi">
      <p className="kpi-label">{tr(label)}</p>
      <div className="kpi-value">
        <strong>{tr(value)}</strong>
        {delta && <span className={`kpi-delta ${tone}`}>{delta}</span>}
      </div>
      {note && <small className="kpi-note">{note}</small>}
    </article>
  )
}
