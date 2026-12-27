import { tr, useUiLanguage, localizeCountry } from "../lib/i18n"
import { useId } from 'react'
import { TextField } from './FormField'
import { countryCodeOptions } from '../lib/countries'

import { relationships, genders, type Companion } from '../lib/companion'

export function CompanionFields({ value, onChange }: { value: Companion; onChange: (value: Companion) => void }) {
  useUiLanguage()
  const id = useId()
  const update = (patch: Partial<Companion>) => onChange({ ...value, ...patch })
  return <>
    <TextField label={tr("Companion full name")} value={value.full_name} required maxLength={200} onChange={e => update({ full_name: e.target.value })} />
    <div className="field"><label htmlFor={id+'-relationship'}>{tr("Relationship")}</label><select id={id+'-relationship'} required value={value.relationship} onChange={e => update({ relationship: e.target.value })}>
      <option value="" disabled>{tr("Select relationship")}</option>{relationships.map(r => <option key={r} value={r}>{tr(r)}</option>)}
    </select></div>
    <TextField label={value.relationship === 'Child' ? tr("Companion mobile (optional)") : tr("Companion mobile number")} type="tel" value={value.phone} required={value.relationship !== 'Child'} placeholder="+255…" maxLength={25} onChange={e => update({ phone: e.target.value })} />
    <div className="field"><label htmlFor={id+'-gender'}>{tr("Gender")}</label><select id={id+'-gender'} value={value.gender} required onChange={e => update({ gender: e.target.value })}>
      <option value="" disabled>{tr("Select gender")}</option>{genders.map(g => <option key={g} value={g}>{tr(g)}</option>)}
    </select></div>
    <div className="field"><label htmlFor={id+'-nationality'}>{tr("Nationality")}</label><select id={id+'-nationality'} value={value.citizenship_iso} required onChange={e => update({ citizenship_iso: e.target.value })}>
      <option value="" disabled>{tr("Select country")}</option>{countryCodeOptions.map(c => <option key={c.code} value={c.code}>{localizeCountry(c.code,c.name)}</option>)}
    </select></div>
  </>
}
