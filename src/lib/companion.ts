import { countryCodeOptions } from './countries'

export const relationships = ['Partner', 'Spouse', 'Child', 'Other'] as const
export const genders = ['Male', 'Female', 'Other', 'Prefer not to say'] as const

export type Companion = {
  full_name: string; phone: string; gender: string; citizenship_iso: string; relationship: string
}
export const emptyCompanion = (): Companion => ({
  full_name: '', phone: '', gender: '', citizenship_iso: '', relationship: ''
})

export function normalizeGuestPhone(raw: string) {
  const p = raw.replace(/[\s()-]/g, '')
  if (/^0[67]\d{8}$/.test(p)) return '+255' + p.slice(1)
  if (/^255[67]\d{8}$/.test(p)) return '+' + p
  return p
}
export function cleanCompanion(guest: Companion): Companion {
  return {
    full_name: guest.full_name.trim(), phone: normalizeGuestPhone(guest.phone),
    gender: guest.gender, citizenship_iso: guest.citizenship_iso, relationship: guest.relationship
  }
}
export function companionError(guest: Companion) {
  if (!guest.full_name || guest.full_name.length > 200) return 'Enter the accompanying guest’s full name.'
  if (!genders.some(g => g === guest.gender)) return 'Select the accompanying guest’s gender.'
  if (!relationships.some(r => r === guest.relationship)) return 'Select the accompanying guest’s relationship.'
  if (!countryCodeOptions.some(c => c.code === guest.citizenship_iso)) return 'Select the accompanying guest’s nationality.'
  if ((!guest.phone && guest.relationship !== 'Child') || (guest.phone && !/^\+[1-9]\d{6,14}$/.test(guest.phone))) return 'Enter a valid accompanying guest mobile number with country code.'
  return ''
}
