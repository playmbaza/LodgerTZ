import { useMemo, useState } from 'react'
import { Kpi } from '../../components/Kpi'
import { EmptyState } from '../../components/EmptyState'
import { StatusPill } from '../../components/StatusPill'
import { SettingEditor } from '../../components/SettingEditor'
import { TextField } from '../../components/FormField'
import { SkeletonKpiRow, SkeletonCard } from '../../components/Skeleton'
import { formatSettingValue, humanize, settingKind } from '../../lib/format'

export type SettingRow = { setting_key: string; setting_value: unknown; updated_at: string | null }
export type FlagRow = { flag_key: string; enabled: boolean; description: string; updated_at: string | null }

function latest(values: (string | null)[]) {
  const times = values.filter(Boolean).map((value) => new Date(value as string).getTime())
  return times.length ? new Date(Math.max(...times)).toLocaleDateString() : '—'
}

function FlagEditor({ flag, busy, onSave }: { flag: FlagRow; busy: boolean; onSave: (key: string, description: string, enabled: boolean, reason: string) => Promise<boolean> }) {
  const [enabled, setEnabled] = useState(flag.enabled)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const changed = enabled !== flag.enabled

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError(null)
    if (reason.trim().length < 3) return setError('Add a short reason for this change.')
    const saved = await onSave(flag.flag_key, flag.description, enabled, reason.trim())
    if (saved) setReason('')
    else setError('This change was not saved. See the message above.')
  }

  return (
    <form className="setting-editor" onSubmit={(event) => void submit(event)} noValidate>
      <label className="switch-row">
        <input type="checkbox" role="switch" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
        <span>{enabled ? 'On' : 'Off'}</span>
      </label>
      <TextField label="Reason for change" value={reason} onChange={(event) => setReason(event.target.value)} placeholder="e.g. Pilot for one lodge" />
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="setting-actions">
        <button className="primary" type="submit" disabled={busy || !changed}>{busy ? 'Saving…' : 'Save'}</button>
      </div>
    </form>
  )
}

export function SettingsPage({ settings, flags, showFlags, pending, error, busy, onSaveSetting, onSaveFlag }: {
  settings: SettingRow[] | undefined
  flags: FlagRow[] | undefined
  showFlags: boolean
  pending: boolean
  error: string | null
  busy: boolean
  onSaveSetting: (key: string, next: unknown, reason: string) => Promise<void>
  onSaveFlag: (key: string, description: string, enabled: boolean, reason: string) => Promise<boolean>
}) {
  const settingRows = useMemo(() => settings ?? [], [settings])
  const flagRows = useMemo(() => flags ?? [], [flags])
  const lastChanged = latest([...settingRows.map((row) => row.updated_at), ...flagRows.map((row) => row.updated_at)])

  return <>
    {pending
      ? <SkeletonKpiRow count={3} />
      : <div className="kpi-grid">
        <Kpi label="Application settings" value={String(settingRows.length)} />
        {showFlags && <Kpi label="Features switched on" value={`${flagRows.filter((row) => row.enabled).length} of ${flagRows.length}`} tone="positive" />}
        <Kpi label="Last changed" value={lastChanged} />
      </div>}

    {error && <p className="form-error" role="alert">{error}</p>}

    <section className="panel">
      <h2 className="panel-title">Application settings</h2>
      <p className="muted-text">Changes take effect for everyone. Each one needs a reason, which is kept in the audit log.</p>
      {pending
        ? <SkeletonCard lines={3} />
        : settingRows.length === 0
          ? <EmptyState title="No settings yet" description="Application settings appear here once they are created." />
          : <div className="setting-grid">
            {settingRows.map((setting) => <article key={setting.setting_key} className="setting-card">
              <div className="setting-head">
                <div>
                  <b>{humanize(setting.setting_key)}</b>
                  <small><code>{setting.setting_key}</code></small>
                </div>
                {settingKind(setting.setting_value) === 'boolean'
                  ? <StatusPill value={Boolean(setting.setting_value)} />
                  : <span className="setting-value">{formatSettingValue(setting.setting_value)}</span>}
              </div>
              <SettingEditor settingKey={setting.setting_key} value={setting.setting_value} busy={busy} onSave={onSaveSetting} />
            </article>)}
          </div>}
    </section>

    {showFlags && <section className="panel">
      <h2 className="panel-title">Feature flags</h2>
      <p className="muted-text">Turn features on or off for the platform. Flags control what people see, not what they are allowed to do.</p>
      {pending
        ? <SkeletonCard lines={3} />
        : flagRows.length === 0
          ? <EmptyState title="No feature flags yet" description="Feature flags appear here once they are created." />
          : <div className="setting-grid">
            {flagRows.map((flag) => <article key={flag.flag_key} className="setting-card">
              <div className="setting-head">
                <div>
                  <b>{humanize(flag.flag_key)}</b>
                  <small>{flag.description}</small>
                </div>
                <StatusPill value={flag.enabled} />
              </div>
              <FlagEditor flag={flag} busy={busy} onSave={onSaveFlag} />
            </article>)}
          </div>}
    </section>}
  </>
}
