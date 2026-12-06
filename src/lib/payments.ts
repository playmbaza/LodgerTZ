import { formatTZS } from './money'

export const PAYMENT_METHODS = ['Cash', 'M-Pesa', 'Mixx by Yas', 'Airtel Money', 'HaloPesa', 'Bank transfer', 'Card'] as const

export type StayForBalance = { id: string; rate: number; nights: number }
export type PaymentForBalance = { stay_id: string; amount: number }

export type StayBalance = { stayId: string; bookedValue: number; paid: number; balance: number }

/** Whole-TZS booked value for a stay: nightly rate multiplied by nights. */
export function bookedValueOf(stay: StayForBalance): number {
  return Number(stay.rate) * Number(stay.nights)
}

/** Outstanding balance per stay. Payments for unknown stays are ignored. */
export function stayBalances(stays: StayForBalance[], payments: PaymentForBalance[]): StayBalance[] {
  const paidByStay = new Map<string, number>()
  for (const payment of payments) {
    paidByStay.set(payment.stay_id, (paidByStay.get(payment.stay_id) ?? 0) + Number(payment.amount))
  }
  return stays.map((stay) => {
    const bookedValue = bookedValueOf(stay)
    const paid = paidByStay.get(stay.id) ?? 0
    return { stayId: stay.id, bookedValue, paid, balance: Math.max(0, bookedValue - paid) }
  })
}

/** Returns a user-facing message when the amount cannot be collected, otherwise null. */
export function collectionError(amount: number, balance: number): string | null {
  if (balance <= 0) return 'This stay has no outstanding balance.'
  if (!Number.isSafeInteger(amount)) return 'Enter a whole amount in TZS.'
  if (amount <= 0) return 'The amount must be more than zero.'
  if (amount > balance) return 'The amount cannot be more than the outstanding balance.'
  return null
}

export type PaymentAttempt = { id: string; stayId: string; amount: number; method: string }

/**
 * Reuses an unfinished attempt when the stay, amount and method are unchanged, so a retried
 * request is recognised by the server as the same payment. Otherwise starts a new attempt.
 */
export function reuseOrStartAttempt(
  existing: PaymentAttempt | null,
  values: { stayId: string; amount: number; method: string },
  makeId: () => string = () => crypto.randomUUID()
): PaymentAttempt {
  if (existing && existing.stayId === values.stayId && existing.amount === values.amount && existing.method === values.method) {
    return existing
  }
  return { id: makeId(), ...values }
}

/** Formats a whole-TZS value. Matches the app's existing convention of passing minor units to formatTZS. */
export function formatWholeTzs(value: number): string {
  return formatTZS(value * 100)
}
