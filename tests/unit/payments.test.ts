import { describe, expect, it } from 'vitest'
import { collectionError, reuseOrStartAttempt, stayBalances } from '../../src/lib/payments'

describe('stayBalances', () => {
  it('computes booked value, paid and balance per stay', () => {
    const rows = stayBalances(
      [{ id: 'a', rate: 45000, nights: 3 }, { id: 'b', rate: 30000, nights: 2 }],
      [{ stay_id: 'a', amount: 50000 }, { stay_id: 'a', amount: 10000 }, { stay_id: 'unknown', amount: 999 }]
    )
    expect(rows).toEqual([
      { stayId: 'a', bookedValue: 135000, paid: 60000, balance: 75000 },
      { stayId: 'b', bookedValue: 60000, paid: 0, balance: 60000 }
    ])
  })

  it('never reports a negative balance when a stay is overpaid by adjustment', () => {
    const [row] = stayBalances([{ id: 'a', rate: 1000, nights: 1 }], [{ stay_id: 'a', amount: 1500 }])
    expect(row.balance).toBe(0)
  })

  it('accepts numeric strings returned by the API', () => {
    const [row] = stayBalances([{ id: 'a', rate: '45000' as unknown as number, nights: '2' as unknown as number }], [])
    expect(row.balance).toBe(90000)
  })
})

describe('collectionError', () => {
  it('rejects collection when nothing is outstanding', () => {
    expect(collectionError(100, 0)).toMatch(/no outstanding balance/)
  })

  it('rejects non-integer, zero, negative and over-balance amounts', () => {
    expect(collectionError(12.5, 100)).toMatch(/whole amount/)
    expect(collectionError(0, 100)).toMatch(/more than zero/)
    expect(collectionError(-5, 100)).toMatch(/more than zero/)
    expect(collectionError(101, 100)).toMatch(/more than the outstanding/)
  })

  it('accepts amounts from one up to the full balance', () => {
    expect(collectionError(1, 100)).toBeNull()
    expect(collectionError(100, 100)).toBeNull()
  })
})

describe('reuseOrStartAttempt', () => {
  const makeIdFactory = () => {
    let next = 0
    return () => `req-${++next}`
  }

  it('starts a new attempt when there is none', () => {
    expect(reuseOrStartAttempt(null, { stayId: 's', amount: 100, method: 'Cash' }, makeIdFactory())).toEqual({
      id: 'req-1', stayId: 's', amount: 100, method: 'Cash'
    })
  })

  it('reuses the same request id for an identical retry', () => {
    const makeId = makeIdFactory()
    const first = reuseOrStartAttempt(null, { stayId: 's', amount: 100, method: 'Cash' }, makeId)
    const retry = reuseOrStartAttempt(first, { stayId: 's', amount: 100, method: 'Cash' }, makeId)
    expect(retry.id).toBe(first.id)
  })

  it('starts a new request id when the amount, method or stay changes', () => {
    const makeId = makeIdFactory()
    const first = reuseOrStartAttempt(null, { stayId: 's', amount: 100, method: 'Cash' }, makeId)
    expect(reuseOrStartAttempt(first, { stayId: 's', amount: 200, method: 'Cash' }, makeId).id).toBe('req-2')
    expect(reuseOrStartAttempt(first, { stayId: 't', amount: 100, method: 'Cash' }, makeId).id).toBe('req-3')
    expect(reuseOrStartAttempt(first, { stayId: 's', amount: 100, method: 'M-Pesa' }, makeId).id).toBe('req-4')
  })
})
