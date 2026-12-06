import { describe, expect, it } from 'vitest'
import { selectTotpFactor } from '../../src/lib/mfa'

describe('admin TOTP factor selection', () => {
  it('prefers a verified factor when both verified and pending factors exist', () => {
    const factors = [
      { id: 'pending', status: 'unverified' },
      { id: 'verified', status: 'verified' }
    ]

    expect(selectTotpFactor(factors)).toEqual({
      factor: factors[1],
      state: 'verified'
    })
  })

  it('selects an unverified factor so setup can be resumed or restarted', () => {
    const factor = { id: 'pending', status: 'unverified' }

    expect(selectTotpFactor([factor])).toEqual({ factor, state: 'pending' })
  })
})
