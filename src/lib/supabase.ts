import { createClient } from '@supabase/supabase-js'
import { z } from 'zod'
import type { Database } from '../types/database'
import type { AccountStatus, Role } from '../types'

const config = z.object({
  url: z.string().url(),
  key: z.string().min(1)
}).safeParse({
  url: import.meta.env.VITE_SUPABASE_URL,
  key: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
})

export const supabase = config.success
  ? createClient<Database>(config.data.url, config.data.key)
  : null
export const isSupabaseConfigured = supabase !== null

const profileSchema = z.object({
  role: z.enum(['RECEPTIONIST', 'LODGE_OWNER']),
  lodge_id: z.string().uuid().nullable(),
  account_status: z.enum(['PENDING_VERIFICATION', 'PENDING_APPROVAL', 'ACTIVE', 'SUSPENDED', 'REJECTED', 'DISABLED'])
})

export type AuthProfile = { role: Role; lodgeId: string | null; accountStatus: AccountStatus }

export async function fetchAuthProfile(userId: string): Promise<AuthProfile> {
  if (!supabase) throw new Error('Supabase is not configured.')
  let { data, error } = await supabase
    .from('profiles')
    .select('role,lodge_id,account_status')
    .eq('user_id', userId)
    .maybeSingle()
  if (!error && !data) {
    const { error: setupError } = await supabase.rpc('initialize_owner_profile', {})
    if (setupError) throw new Error(setupError.message)
    const updated = await supabase.from('profiles').select('role,lodge_id,account_status').eq('user_id', userId).single()
    data = updated.data
    error = updated.error
  }
  if (error) throw new Error(`Could not load the account role: ${error.message}`)
  const parsed = profileSchema.safeParse(data)
  if (!parsed.success) throw new Error('The account has no valid server-assigned portal role.')
  if (parsed.data.account_status !== 'ACTIVE' && !(
    parsed.data.role === 'LODGE_OWNER' &&
    ['PENDING_VERIFICATION', 'PENDING_APPROVAL'].includes(parsed.data.account_status)
  )) {
    throw new Error('This account is not active. Contact your lodge owner.')
  }
  if (parsed.data.role === 'RECEPTIONIST' && !parsed.data.lodge_id) {
    throw new Error('The account is not assigned to a lodge.')
  }
  return { role: parsed.data.role, lodgeId: parsed.data.lodge_id, accountStatus: parsed.data.account_status }
}

export function getSupabaseError(error: unknown): string {
  if (error instanceof Error) return error.message
  if (
    typeof error === 'object' &&
    error !== null &&
    'message' in error &&
    typeof error.message === 'string'
  ) {
    return error.message
  }
  return 'The Supabase request failed. Please try again.'
}
