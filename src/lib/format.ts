/** "SYSTEM_ADMIN" -> "System admin", "maintenance-mode" -> "Maintenance mode". */
export function humanize(value: string | null | undefined): string {
  if (!value) return '—'
  const text = value.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase()
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** Shows the first 8 characters of an identifier. The full value stays available as a title. */
export function shortId(id: string | null | undefined): string {
  if (!id) return '—'
  return id.length <= 12 ? id : `${id.slice(0, 8)}…`
}

/** "profile" + uuid -> "Profile · b9135e63…" */
export function targetLabel(type: string | null | undefined, id: string | null | undefined): string {
  if (!type && !id) return '—'
  return [humanize(type), shortId(id)].filter((part) => part !== '—').join(' · ')
}

export type SettingKind = 'boolean' | 'number' | 'text' | 'list' | 'other'

export function settingKind(value: unknown): SettingKind {
  if (typeof value === 'boolean') return 'boolean'
  if (typeof value === 'number') return 'number'
  if (typeof value === 'string') return 'text'
  if (Array.isArray(value) && value.every((item) => typeof item === 'string')) return 'list'
  return 'other'
}

/** Readable value for a setting. Complex values are summarised instead of dumped as JSON. */
export function formatSettingValue(value: unknown): string {
  if (value === null || value === undefined) return '—'
  if (typeof value === 'boolean') return value ? 'On' : 'Off'
  if (typeof value === 'number' || typeof value === 'string') return String(value)
  if (Array.isArray(value)) return value.map((item) => formatSettingValue(item)).join(', ')
  return 'Custom settings'
}
