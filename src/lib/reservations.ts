export const MAX_RESERVATION_MS = 365 * 24 * 60 * 60 * 1000
const GRACE_MS = 5 * 60 * 1000

/** Returns a user-facing message when the reservation window is not acceptable, otherwise null. */
export function reservationWindowError(checkIn: Date | null, expectedOut: Date | null, now: Date): string | null {
  if (!checkIn || Number.isNaN(checkIn.getTime())) return 'Enter the arrival date and time.'
  if (!expectedOut || Number.isNaN(expectedOut.getTime())) return 'Enter the departure date and time.'
  if (checkIn.getTime() < now.getTime() - GRACE_MS) return 'The arrival cannot be in the past.'
  if (expectedOut.getTime() <= checkIn.getTime()) return 'Departure must be after arrival.'
  if (expectedOut.getTime() - checkIn.getTime() > MAX_RESERVATION_MS) return 'A reservation can cover at most 365 days.'
  return null
}

/**
 * Normalises a Tanzanian or international mobile number to +<country><number>.
 * Returns null when the input is empty, and an error when it cannot be read as a phone number.
 */
export function normalizeGuestPhone(raw: string): { value: string | null; error: string | null } {
  const compact = raw.replace(/[\s()-]/g, '')
  if (compact === '') return { value: null, error: null }
  let value = compact
  if (/^0[67]\d{8}$/.test(compact)) value = '+255' + compact.slice(1)
  else if (/^255[67]\d{8}$/.test(compact)) value = '+' + compact
  if (!/^\+\d{8,15}$/.test(value)) return { value: null, error: 'Enter a valid mobile number, for example +255 712 345 678.' }
  return { value, error: null }
}
