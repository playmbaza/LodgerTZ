import { useState } from 'react'
import { Drawer } from './Drawer'
import { SubmitButton } from './FormField'

/** Asks for an audit reason before a sensitive change. Replaces browser prompts. */
export function ReasonDialog({ eyebrow, title, description, confirmLabel, busy, onCancel, onConfirm }: {
  eyebrow?: string
  title: string
  description: string
  confirmLabel: string
  busy: boolean
  onCancel: () => void
  onConfirm: (reason: string) => Promise<boolean>
}) {
  const [reason, setReason] = useState('')
  const ready = reason.trim().length >= 3

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!ready) return
    const saved = await onConfirm(reason.trim())
    if (saved) setReason('')
  }

  return (
    <Drawer eyebrow={eyebrow} title={title} onClose={onCancel}>
      <form id="reason-dialog-form" className="form-stack" onSubmit={(event) => void submit(event)} noValidate>
        <p className="muted-text">{description}</p>
        <label>Reason for this change
          <textarea value={reason} onChange={(event) => setReason(event.target.value)} minLength={3} maxLength={500} required placeholder="Briefly explain why" />
        </label>
        <div className="doc-actions">
          <SubmitButton busy={busy} disabled={!ready} className="primary" idle={confirmLabel} pending="Saving…" />
          <button type="button" className="secondary" onClick={onCancel}>Cancel</button>
        </div>
      </form>
    </Drawer>
  )
}
