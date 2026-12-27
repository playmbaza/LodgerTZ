import { tr, useUiLanguage, uiError } from "../lib/i18n"
import { useState } from 'react'
import { settingKind, formatSettingValue } from '../lib/format'
import { TextField } from './FormField'

/** Type-aware editor for one application setting. JSON is only shown for complex values. */
export function SettingEditor({ settingKey, value, busy, onSave }: {
  settingKey: string
  value: unknown
  busy: boolean
  onSave: (key: string, next: unknown, reason: string) => Promise<void>
}) {
  useUiLanguage()
  const kind = settingKind(value)
  const initial: string | boolean = kind === 'boolean'
    ? value as boolean
    : kind === 'list'
      ? (value as string[]).join(', ')
      : kind === 'other'
        ? JSON.stringify(value, null, 2)
        : String(value ?? '')
  const [draft, setDraft] = useState<string | boolean>(initial)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const changed = draft !== initial

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError(null)
    let next: unknown
    if (kind === 'boolean') next = draft
    else if (kind === 'number') {
      next = Number(draft)
      if (!Number.isFinite(next as number) || String(draft).trim() === '') return setError('Enter a number.')
    } else if (kind === 'list') next = String(draft).split(',').map((item) => item.trim()).filter(Boolean)
    else if (kind === 'other') {
      try { next = JSON.parse(String(draft)) } catch { return setError('This value needs valid JSON. Check brackets and quotes.') }
    } else next = String(draft).trim()
    if (reason.trim().length < 3) return setError('Add a short reason for this change.')
    await onSave(settingKey, next, reason.trim())
    setReason('')
  }

  return (
    <form className="setting-editor" onSubmit={(event) => void submit(event)} noValidate>
      {kind === 'boolean' && (
        <label className="switch-row">
          <input type="checkbox" role="switch" checked={draft === true} onChange={(event) => setDraft(event.target.checked)} />
          <span>{draft ? tr("On") : tr("Off")}</span>
        </label>
      )}
      {(kind === 'text' || kind === 'number') && (
        <TextField
          label={tr("New value")}
          type={kind === 'number' ? 'number' : 'text'}
          value={String(draft)}
          onChange={(event) => setDraft(event.target.value)}
        />
      )}
      {kind === 'list' && (
        <TextField label={tr("Values, separated by commas")} value={String(draft)} onChange={(event) => setDraft(event.target.value)} placeholder="en, sw" />
      )}
      {kind === 'other' && (
        <label>{tr("Advanced value (JSON)")}<textarea rows={4} value={String(draft)} onChange={(event) => setDraft(event.target.value)} />
        </label>
      )}
      <TextField
        label={tr("Reason for change")}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        placeholder={tr("e.g. Rebrand")}
      />
      {error && <p className="form-error" role="alert">{uiError(error)}</p>}
      <div className="setting-actions">
        <button className="primary" type="submit" disabled={busy || !changed}>{busy ? tr("Saving…") : tr("Save")}</button>
        <span className="setting-current">{tr("Now:") + " "}{formatSettingValue(value)}</span>
      </div>
    </form>
  )
}
