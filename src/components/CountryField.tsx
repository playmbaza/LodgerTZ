import { SelectField } from './FormField'
import { countryNames } from '../lib/countries'

export function CountryField({ name, label }: { name: string; label: string }) {
  return <SelectField name={name} label={label} required defaultValue="" options={['', ...countryNames]} />
}
