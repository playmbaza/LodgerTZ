export function selectTotpFactor<T extends { id: string; status: string }>(
  factors: readonly T[]
): { factor: T; state: 'verified' | 'pending' } | null {
  const verified = factors.find((factor) => factor.status === 'verified')
  if (verified) return { factor: verified, state: 'verified' }

  const pending = factors.find((factor) => factor.status === 'unverified')
  return pending ? { factor: pending, state: 'pending' } : null
}
