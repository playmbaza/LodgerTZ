import { describe, expect, it } from 'vitest'
import { getSupabaseError } from '../../src/lib/supabase'

describe('Supabase error messages', () => {
  it('returns the message from a plain PostgREST error object', () => {
    expect(getSupabaseError({
      code: '42501',
      message: 'Active system administrator with MFA is required'
    })).toBe('Active system administrator with MFA is required')
  })

  it('uses a fallback for errors without a message', () => {
    expect(getSupabaseError({ code: 'UNKNOWN' })).toBe('The Supabase request failed. Please try again.')
  })
})
