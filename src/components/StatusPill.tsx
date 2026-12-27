import { tr, useUiLanguage } from "../lib/i18n"
import { humanize } from '../lib/format'

type Tone = 'positive' | 'negative' | 'warning' | 'neutral'

const positive = ['LIVE', 'SUCCESS', 'SUCCEEDED', 'DELIVERED', 'RECEIVED', 'ACTIVE', 'OK', 'HEALTHY', 'VERIFIED', 'AVAILABLE', 'APPROVED', 'COMPLETE', 'COMPLETED', 'REPORTING']
const negative = ['SUSPENDED', 'DISABLED', 'FAILED', 'ERROR', 'REJECTED', 'TIMEOUT', 'DOWN', 'CRITICAL', 'MAINTENANCE']
const warning = ['PENDING', 'PENDING_VERIFICATION', 'DEGRADED', 'WARNING', 'NEEDS_ATTENTION', 'NEEDS_CLEANING']

function toneOf(value: string): Tone {
  const key = value.trim().toUpperCase().replace(/[\s-]+/g, '_')
  if (positive.includes(key)) return 'positive'
  if (negative.includes(key)) return 'negative'
  if (warning.includes(key) || key.startsWith('PENDING')) return 'warning'
  return 'neutral'
}

/** Colored status with a readable label. Booleans read as On and Off. */
export function StatusPill({ value }: { value: string | boolean | null | undefined }) {
  useUiLanguage()
  if (typeof value === 'boolean') {
    return <span className="status-pill" data-tone={value ? 'positive' : 'neutral'}>{value ? tr("On") : tr("Off")}</span>
  }
  if (!value) return <span className="status-pill" data-tone="neutral">{tr("Unknown")}</span>
  return <span className="status-pill" data-tone={toneOf(value)}>{tr(humanize(value))}</span>
}
