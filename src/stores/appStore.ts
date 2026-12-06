import { create } from 'zustand'
import type { AccountStatus, Role } from '../types'
import type { AuthProfile } from '../lib/supabase'

interface AppState {
  role: Role | null
  accountStatus: AccountStatus | null
  authReady: boolean
  authError: string | null
  lodgeId: string
  setAuthenticatedProfile: (profile: AuthProfile) => void
  setAuthReady: (ready: boolean) => void
  setAuthError: (message: string | null) => void
  logout: () => void
}

if (typeof window !== 'undefined') {
  window.localStorage.removeItem('lodgeledger-demo')
  window.localStorage.removeItem('ll-data')
  window.sessionStorage.removeItem('ll-role')
}

export const useAppStore = create<AppState>()((set) => ({
  role: null,
  accountStatus: null,
  authReady: false,
  authError: null,
  lodgeId: '',
  setAuthenticatedProfile: (profile) => set({
    role: profile.role,
    accountStatus: profile.accountStatus,
    lodgeId: profile.lodgeId ?? '',
    authError: null
  }),
  setAuthReady: (authReady) => set({ authReady }),
  setAuthError: (authError) => set({ authError }),
  logout: () => set({ role: null, accountStatus: null, lodgeId: '', authError: null })
}))
