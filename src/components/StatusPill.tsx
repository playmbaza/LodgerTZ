import { humanize } from '../lib/format'

type Tone = 'positive' | 'negative' | 'warning' | 'neutral'

const positive = ['LIVE', 'SUCCESS', 'SUCCEEDED', 'DELIVERED', 'RECEIVED', 'ACTIVE', 'OK', 'HEALTHY', 'VERIFIED', 'AVAILABLE', 'APPROVED', 'COMPLETE', 'COMPLETED', 'REPORTING']
const negative = ['SUSPENDED', 'DISABLED', 'FAILED', 'ERROR', 'REJECTED', 'TIMEOUT', 'DOWN', 'CRITICAL']
const warning = ['PENDING', 'PENDING_VERIFICATION', 'DEGRADED', 'WARNING', 'NEEDS_ATTENTION']

function toneOf(value: string): Tone {
  const key = value.toUpperCase()
  if (positive.includes(key)) return 'positive'
  if (negative.includes(key)) return 'negative'
  if (warning.includes(key) || key.startsWith('PENDING')) return 'warning'
  return 'neutral'
}

/** Colored status with a readable label. Booleans read as On and Off. */
export function StatusPill({ value }: { value: string | boolean | null | undefined }) {
  if (typeof value === 'boolean') {
    return <span className="status-pill" data-tone={value ? 'positive' : 'neutral'}>{value ? 'On' : 'Off'}</span>
  }
  if (!value) return <span className="status-pill" data-tone="neutral">Unknown</span>
  return <span className="status-pill" data-tone={toneOf(value)}>{humanize(value)}</span>
}
