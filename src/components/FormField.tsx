import { tr, useUiLanguage, uiError } from "../lib/i18n"
import { useId, useState, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react'
import { Eye, EyeOff } from 'lucide-react'

type FieldBaseProps = InputHTMLAttributes<HTMLInputElement> & {
  label: ReactNode
  error?: string | null
  hint?: string
}

function useFieldIds(hint?: string, error?: string | null) {
  const id = useId()
  const hintId = hint ? `${id}-hint` : undefined
  const errorId = error ? `${id}-error` : undefined
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined
  return { id, hintId, errorId, describedBy }
}

/** Label above input, optional hint, inline error shown after blur or submit. */
export function TextField({ label, error, hint, ...input }: FieldBaseProps) {
  useUiLanguage()
  const { id, hintId, errorId, describedBy } = useFieldIds(hint, error)
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} aria-invalid={error ? true : undefined} aria-describedby={describedBy} {...input} />
      {hint && !error && <p id={hintId} className="field-hint">{tr(hint)}</p>}
      {error && <p id={errorId} className="field-error">{uiError(error)}</p>}
    </div>
  )
}

export function SelectField({ label, error, hint, options, ...select }: Omit<SelectHTMLAttributes<HTMLSelectElement>, 'children'> & {
  label: ReactNode
  error?: string | null
  hint?: string
  options: readonly string[]
}) {
  useUiLanguage()
  const { id, hintId, errorId, describedBy } = useFieldIds(hint, error)
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} aria-invalid={error ? true : undefined} aria-describedby={describedBy} {...select}>
        {options.map((option) => <option key={option} value={option}>{tr(option)}</option>)}
      </select>
      {hint && !error && <p id={hintId} className="field-hint">{tr(hint)}</p>}
      {error && <p id={errorId} className="field-error">{uiError(error)}</p>}
    </div>
  )
}

export function PasswordField({ label, error, hint, ...input }: FieldBaseProps) {
  useUiLanguage()
  const [visible, setVisible] = useState(false)
  const { id, hintId, errorId, describedBy } = useFieldIds(hint, error)
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="password-field">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          {...input}
        />
        <button
          type="button"
          className="password-toggle"
          aria-label={visible ? tr("Hide password") : tr("Show password")}
          aria-pressed={visible}
          onClick={() => setVisible((value) => !value)}
        >
          {visible ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>
      {hint && !error && <p id={hintId} className="field-hint">{tr(hint)}</p>}
      {error && <p id={errorId} className="field-error">{uiError(error)}</p>}
    </div>
  )
}

/**
 * Submit button whose label swaps without changing width: both labels occupy
 * the same grid cell and the inactive one is hidden, so the button never jitters.
 */
export function SubmitButton({ busy, disabled, idle, pending, className = 'primary wide', form }: {
  busy: boolean
  disabled?: boolean
  idle: string
  pending: string
  className?: string
  form?: string
}) {
  useUiLanguage()
  return (
    <button type="submit" form={form} className={className} disabled={busy || disabled} aria-busy={busy}>
      <span className="btn-label">
        <span aria-hidden={busy} className={busy ? 'is-hidden' : undefined}>{tr(idle)}</span>
        <span aria-hidden={!busy} className={busy ? undefined : 'is-hidden'}>{tr(pending)}</span>
      </span>
    </button>
  )
}
