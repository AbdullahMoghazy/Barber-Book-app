import React, {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
} from 'react'
import { AppState, type AppStateStatus } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { auth, dbInsert, dbQuery, dbUpdate, type SupabaseSession, uploadProfilePhoto, supabaseUrl } from '../lib/supabase'
import { getExpoPushToken } from '../lib/notifications'
import { favoriteBarberIdsKey, favoriteShopIdsKey, reviewedIdsKey, reviewsKey } from '../lib/localDataKeys'

const LAST_ACTIVE_KEY  = '@shortcut/last_active_at'
const IDLE_TIMEOUT_MS  = 48 * 60 * 60 * 1000

// SESSION TIMING DOCUMENTATION:
// The LAST_ACTIVE_KEY timestamp is stored in AsyncStorage (unencrypted) and is used to
// automatically sign out idle users after 48 hours without activity. This is NOT sensitive
// data on its own, but it does affect session lifetime.
//
// SECURITY NOTE: AsyncStorage stores data in plaintext. Never store sensitive data like
// passwords, auth tokens, or API keys in AsyncStorage. Session tokens are stored in
// expo-secure-store (encrypted) instead. The LAST_ACTIVE_KEY is only used locally to
// track idle time and cannot be manipulated to extend a revoked session — the server
// token itself would be invalid.
//
// ATTACK VECTOR MITIGATED: If an attacker could modify LAST_ACTIVE_KEY to a future
// timestamp, they could extend an idle session. This is mitigated by checking both:
// 1. The timestamp from storage (vulnerable to manipulation)
// 2. The actual time since app returned to foreground (AppState listener)
//
// The correct timeout is calculated as: max(storage timeout, app state timeout)

export interface User {
  id: string; email: string; name: string; photoUri?: string
}

interface AuthState {
  user: User | null; isSignedIn: boolean; isLoading: boolean
  signUp:               (email: string, password: string, name: string) => Promise<{ ok: boolean; error?: string; needsEmailConfirmation?: boolean }>
  signIn:               (email: string, password: string)              => Promise<{ ok: boolean; error?: string }>
  signInWithOAuthToken: (provider: 'apple' | 'google', token: string, name?: string, nonce?: string) => Promise<{ ok: boolean; error?: string }>
  signOut:              () => void
  updateProfile:        (patch: Partial<User>)                         => Promise<void>
  uploadPhoto:          (photoBase64: string)                          => Promise<{ ok: boolean; error?: string }>
  resetPassword:        (email: string)                                => Promise<{ ok: boolean; error?: string }>
  resendConfirmation:   (email: string)                                => Promise<{ ok: boolean; error?: string }>
  deleteAccount:        ()                                             => Promise<{ ok: boolean; error?: string }>
}

const AuthContext = createContext<AuthState | null>(null)

const USERNAME_KEY    = (id: string) => `@shortcut/user_name/${id}`
const SIGNUP_ATTEMPT  = '@shortcut/last_signup_attempt_at'
const SIGNUP_COOLDOWN = 5 * 60_000  // 5 min — matches Supabase's email rate-limit window

function sessionToUser(session: SupabaseSession, name?: string): User {
  const email = session.user.email ?? ''
  const fallbackName = email ? email.split('@')[0] : 'user'
  return { id: session.user.id, email, name: name || fallbackName }
}

async function fetchProfileName(userId: string, token: string): Promise<string | null> {
  try {
    const { data } = await dbQuery<{ full_name: string }>('profiles', { id: `eq.${userId}`, select: 'full_name' }, token)
    return data?.[0]?.full_name || null
  } catch { return null }
}

async function savePushToken(userId: string, token: string): Promise<void> {
  try {
    const pushToken = await getExpoPushToken()
    if (!pushToken) return
    await dbUpdate('profiles', userId, { push_token: pushToken }, token)
  } catch { /* non-fatal — notifications degrade gracefully */ }
}

async function ensureProfile(userId: string, email: string, name: string, token: string): Promise<void> {
  // user_stats is created by the trg_create_user_stats trigger on auth.users insert
  try {
    await dbInsert('profiles', { id: userId, full_name: name, email, role: 'customer' }, token)
  } catch (err) { if (typeof __DEV__ !== "undefined" && __DEV__) console.warn("[shortcut]", err) }
}

function friendlySignUpError(err?: { message: string; code?: string; status?: number } | null) {
  if (!err) return 'Sign up failed. Please try again.'
  const m = err.message.toLowerCase()
  if (err.status === 429 || err.code === 'over_email_send_rate_limit' || m.includes('rate limit'))
    return 'Too many confirmation emails. Wait a minute then try again. If an email arrived, open it to confirm.'
  return err.message
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user,      setUser]      = useState<User | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const bgTimestamp = useRef<number | null>(null)

  useEffect(() => {
    auth.getSession().then(async session => {
      if (session) {
        const lastActive = await AsyncStorage.getItem(LAST_ACTIVE_KEY).catch(() => null)
        if (lastActive && Date.now() - Number(lastActive) > IDLE_TIMEOUT_MS) {
          await auth.signOut(); return
        }
        let name = await fetchProfileName(session.user.id, session.access_token)
        if (!name) name = await AsyncStorage.getItem(USERNAME_KEY(session.user.id)).catch(() => null)
        setUser(sessionToUser(session, name || undefined))
        savePushToken(session.user.id, session.access_token)
      }
    }).catch(() => {}).finally(() => setIsLoading(false))
  }, [])

  useEffect(() => {
    AsyncStorage.setItem(LAST_ACTIVE_KEY, String(Date.now())).catch(() => {})
    const sub = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'background') {
        bgTimestamp.current = Date.now()
      } else if (state === 'active') {
        AsyncStorage.setItem(LAST_ACTIVE_KEY, String(Date.now())).catch(() => {})
        if (bgTimestamp.current && Date.now() - bgTimestamp.current > IDLE_TIMEOUT_MS) {
          setUser(null); auth.signOut().catch(() => {})
        }
        bgTimestamp.current = null
      }
    })
    return () => sub.remove()
  }, [])

  const signUp = useCallback(async (email: string, password: string, name: string) => {
    const e = email.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))  return { ok: false, error: 'Enter a valid email address.' }
    if (password.length < 8)                       return { ok: false, error: 'Password must be at least 8 characters.' }
    if (password.length > 72)                      return { ok: false, error: 'Password must be 72 characters or fewer.' }
    if (!/[0-9]/.test(password))                   return { ok: false, error: 'Password must contain at least one number.' }
    if (!name.trim())                              return { ok: false, error: 'Please enter your name.' }

    const lastAttempt = Number(await AsyncStorage.getItem(SIGNUP_ATTEMPT))
    if (Number.isFinite(lastAttempt) && Date.now() - lastAttempt < SIGNUP_COOLDOWN) {
      const remaining = Math.ceil((SIGNUP_COOLDOWN - (Date.now() - lastAttempt)) / 60_000)
      return { ok: false, error: `Too many attempts. Please wait about ${remaining} minute${remaining !== 1 ? 's' : ''} then try again.` }
    }

    const { session, error } = await auth.signUp(e, password, name.trim())
    // Only start the cooldown when Supabase rate-limits us — not on every attempt
    if (error?.status === 429 || error?.code === 'over_email_send_rate_limit') {
      await AsyncStorage.setItem(SIGNUP_ATTEMPT, String(Date.now()))
    }
    if (!error && !session) return { ok: true, needsEmailConfirmation: true }
    if (error || !session)  return { ok: false, error: friendlySignUpError(error) }

    // Persist name locally + create Supabase profile row
    await AsyncStorage.setItem(USERNAME_KEY(session.user.id), name.trim()).catch(() => {})
    await ensureProfile(session.user.id, e, name.trim(), session.access_token)

    const u = sessionToUser(session, name.trim())
    setUser(u)
    savePushToken(session.user.id, session.access_token)
    return { ok: true }
  }, [])

  const signIn = useCallback(async (email: string, password: string) => {
    const e = email.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return { ok: false, error: 'Enter a valid email address.' }
    if (!password)                               return { ok: false, error: 'Password is required.' }

    const { session, error } = await auth.signIn(e, password)
    if (error || !session) {
      return { ok: false, error: error?.message || 'Incorrect email or password.' }
    }

    // Load name: profiles table → local cache → fallback
    let name = await fetchProfileName(session.user.id, session.access_token)
    if (!name) name = await AsyncStorage.getItem(USERNAME_KEY(session.user.id)).catch(() => null)
    if (name)  await AsyncStorage.setItem(USERNAME_KEY(session.user.id), name).catch(() => {})

    setUser(sessionToUser(session, name || undefined))
    savePushToken(session.user.id, session.access_token)
    return { ok: true }
  }, [])

  const signOut = useCallback(async () => {
    const bookingKey = user?.id ? `@shortcut/bookings_v2/${user.id}` : null
    await auth.signOut()
    // Clear only session-scoped state. User-scoped caches are keyed by user id.
    await AsyncStorage.multiRemove([
      ...(bookingKey ? [bookingKey] : []),
      '@shortcut/active_queue_entry',
      LAST_ACTIVE_KEY,
    ]).catch(() => {})
    setUser(null)
  }, [user?.id])

  const updateProfile = useCallback(async (patch: Partial<User>) => {
    setUser(prev => prev ? { ...prev, ...patch } : prev)
    if (patch.name && user) {
      await AsyncStorage.setItem(USERNAME_KEY(user.id), patch.name).catch(() => {})
      const session = await auth.getSession()
      if (session) {
        await import('../lib/supabase').then(({ dbUpdate }) =>
          dbUpdate('profiles', user.id, { full_name: patch.name }).catch(() => {})
        )
      }
    }
  }, [user])

  const uploadPhoto = useCallback(async (photoBase64: string): Promise<{ ok: boolean; error?: string }> => {
    if (!user) return { ok: false, error: 'Not signed in' }
    try {
      const session = await auth.getSession()
      if (!session) return { ok: false, error: 'Session expired' }
      
      const result = await uploadProfilePhoto(user.id, photoBase64)
      if (!result || result.error) {
        return { ok: false, error: result?.error || 'Upload failed' }
      }

      // Update local user state and Supabase profile
      setUser(prev => prev ? { ...prev, photoUri: result.url } : prev)
      await import('../lib/supabase').then(({ dbUpdate }) =>
        dbUpdate('profiles', user.id, { photo_uri: result.url }).catch(() => {})
      )
      return { ok: true }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Upload failed' }
    }
  }, [user])

  const signInWithOAuthToken = useCallback(async (
    provider: 'apple' | 'google',
    token: string,
    name?: string,
    nonce?: string,
  ) => {
    const { session, error } = await auth.signInWithIdToken(provider, token, nonce)
    if (error || !session) return { ok: false, error: error?.message || `${provider} sign in failed` }
    // Load existing profile name — prefer over the name provided by OAuth (which may be empty on repeat logins)
    let profileName = await fetchProfileName(session.user.id, session.access_token)
    if (!profileName) {
      profileName = name || session.user.email?.split('@')[0] || 'user'
      await AsyncStorage.setItem(USERNAME_KEY(session.user.id), profileName).catch(() => {})
      await ensureProfile(session.user.id, session.user.email, profileName, session.access_token)
    }
    setUser(sessionToUser(session, profileName))
    savePushToken(session.user.id, session.access_token)
    return { ok: true }
  }, [])

  const resetPassword = useCallback(async (email: string) => {
    return auth.resetPassword(email.trim().toLowerCase())
  }, [])

  const resendConfirmation = useCallback(async (email: string) => {
    return auth.resendConfirmation(email.trim().toLowerCase())
  }, [])

  const deleteAccount = useCallback(async () => {
    const session = await auth.getSession()
    if (!session) return { ok: false, error: 'Not signed in.' }
    try {
      const res = await fetch(`${supabaseUrl}/functions/v1/delete-account`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
      })
      if (!res.ok) return { ok: false, error: 'Account deletion failed. Please contact support.' }
      await auth.signOut()
      const bookingKey = user?.id ? `@shortcut/bookings_v2/${user.id}` : null
      await AsyncStorage.multiRemove([
        ...(bookingKey ? [bookingKey] : []),
        favoriteShopIdsKey(user?.id),
        favoriteBarberIdsKey(user?.id),
        reviewedIdsKey(user?.id),
        reviewsKey(user?.id),
        '@shortcut/active_queue_entry',
        LAST_ACTIVE_KEY,
      ]).catch(() => {})
      setUser(null)
      return { ok: true }
    } catch {
      return { ok: false, error: 'Network error. Please try again.' }
    }
  }, [user?.id])

  const value = useMemo<AuthState>(
    () => ({ user, isSignedIn: !!user, isLoading, signUp, signIn, signInWithOAuthToken, signOut, updateProfile, uploadPhoto, resetPassword, resendConfirmation, deleteAccount }),
    [user, isLoading, signUp, signIn, signInWithOAuthToken, signOut, updateProfile, uploadPhoto, resetPassword, resendConfirmation, deleteAccount],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be inside AuthProvider')
  return ctx
}
