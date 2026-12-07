import { describe, expect, it } from 'vitest'
import { normalizeGuestPhone, reservationWindowError } from '../../src/lib/reservations'

const now = new Date('2026-12-07T10:00:00Z')
const at = (iso: string) => new Date(iso)

describe('reservationWindowError', () => {
  it('accepts a future window', () => {
    expect(reservationWindowError(at('2026-12-10T12:00:00Z'), at('2026-12-12T10:00:00Z'), now)).toBeNull()
  })

  it('requires both dates', () => {
    expect(reservationWindowError(null, at('2026-12-12T10:00:00Z'), now)).toMatch(/arrival/)
    expect(reservationWindowError(at('2026-12-10T12:00:00Z'), new Date('x'), now)).toMatch(/departure/)
  })

  it('rejects departures that are not after arrival', () => {
    expect(reservationWindowError(at('2026-12-10T12:00:00Z'), at('2026-12-10T12:00:00Z'), now)).toMatch(/after arrival/)
  })

  it('rejects arrivals in the past, with a short grace period', () => {
    expect(reservationWindowError(at('2026-12-06T10:00:00Z'), at('2026-12-08T10:00:00Z'), now)).toMatch(/past/)
    expect(reservationWindowError(at('2026-12-07T09:58:00Z'), at('2026-12-08T10:00:00Z'), now)).toBeNull()
  })

  it('rejects windows longer than 365 days', () => {
    expect(reservationWindowError(at('2026-12-10T00:00:00Z'), at('2027-12-11T00:00:00Z'), now)).toMatch(/365 days/)
  })
})

describe('normalizeGuestPhone', () => {
  it('turns local Tanzanian numbers into international form', () => {
    expect(normalizeGuestPhone('0712 345 678')).toEqual({ value: '+255712345678', error: null })
    expect(normalizeGuestPhone('255 712-345-678')).toEqual({ value: '+255712345678', error: null })
  })

  it('accepts other international numbers and treats blank as no phone', () => {
    expect(normalizeGuestPhone('+254 712 345 678')).toEqual({ value: '+254712345678', error: null })
    expect(normalizeGuestPhone('   ')).toEqual({ value: null, error: null })
  })

  it('rejects unreadable numbers', () => {
    expect(normalizeGuestPhone('12345').error).toMatch(/valid mobile/)
  })
})
