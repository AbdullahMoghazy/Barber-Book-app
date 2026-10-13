import * as SecureStore from 'expo-secure-store'
import { createClient } from '@supabase/supabase-js'
import type { Session as SDKSession, AuthError, PostgrestError } from '@supabase/supabase-js'
import Sentry from './sentry'
import { SUPABASE_URL as _URL, SUPABASE_ANON_KEY as _KEY } from '../config/env'

const SUPABASE_URL = _URL
const SUPABASE_ANON_KEY = _KEY

export const supabaseUrl = SUPABASE_URL
export const supabaseAnonKey = SUPABASE_ANON_KEY

// ─── SDK client ───────────────────────────────────────────────────────────────
const ExpoSecureStoreAdapter = {
  getItem: (key: string) => SecureStore.getItemAsync(key),
  setItem: (key: string, value: string) => SecureStore.setItemAsync(key, value),
  removeItem: (key: string) => SecureStore.deleteItemAsync(key),
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    storage: ExpoSecureStoreAdapter,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
})

// ─── Shared types ─────────────────────────────────────────────────────────────
interface SupabaseResponse<T> {
  data: T | null
  error: { message: string; code?: string; status?: number } | null
}

export interface SupabaseSession {
  access_token: string
  refresh_token: string
  expires_at: number
  user: { id: string; email: string }
}

// ─── Internal helpers ─────────────────────────────────────────────────────────
const SIGNUP_RATE_LIMIT_MESSAGE =
  'Too many confirmation emails were requested. Wait about a minute, then try again. If an email already arrived, open it to confirm your account.'

function normalizeSupabaseError(message: string, code?: string, status?: number): string {
  const lower = message.toLowerCase()
  if (status === 429 || code === 'over_email_send_rate_limit' || lower.includes('rate limit')) {
    return SIGNUP_RATE_LIMIT_MESSAGE
  }
  return message
}

function toOurSession(session: SDKSession): SupabaseSession {
  return {
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    expires_at: session.expires_at ?? Math.floor(Date.now() / 1000) + (session.expires_in ?? 3600),
    user: { id: session.user.id, email: session.user.email ?? '' },
  }
}

function fromAuthError(err: AuthError): { message: string; code?: string; status?: number } {
  const code = (err as any).code as string | undefined
  return { message: normalizeSupabaseError(err.message, code, err.status), code, status: err.status }
}

function fromPgError(err: PostgrestError): { message: string; code?: string } {
  return { message: err.message, code: err.code }
}

// ─── Auth ─────────────────────────────────────────────────────────────────────
// One-shot cleanup: the pre-SDK implementation stored sessions under this key.
// The SDK uses its own key schema, so this key is now orphaned.
const LEGACY_SESSION_KEY = 'shortcut_supabase_session'
let _legacyKeyCleared = false

export const auth = {
  async signUp(email: string, password: string, name: string) {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { name } },
    })
    if (error) return { session: null, error: fromAuthError(error) }
    if (!data.session) return { session: null, error: null, needsEmailConfirmation: true }
    return { session: toOurSession(data.session), error: null }
  },

  async signIn(email: string, password: string) {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) return { session: null, error: fromAuthError(error) }
    if (!data.session) return { session: null, error: { message: 'No session returned' } }
    return { session: toOurSession(data.session), error: null }
  },

  async signOut() {
    await supabase.auth.signOut()
  },

  async getSession(): Promise<SupabaseSession | null> {
    if (!_legacyKeyCleared) {
      _legacyKeyCleared = true
      SecureStore.deleteItemAsync(LEGACY_SESSION_KEY).catch(() => {})
    }
    const { data, error } = await supabase.auth.getSession()
    if (error || !data.session) return null
    return toOurSession(data.session)
  },

  // _accessToken kept for API compatibility — SDK uses its own session internally
  async changePassword(newPassword: string, _accessToken: string): Promise<{ ok: boolean; error?: string }> {
    const { error } = await supabase.auth.updateUser({ password: newPassword })
    if (error) return { ok: false, error: error.message }
    return { ok: true }
  },

  async resetPassword(email: string): Promise<{ ok: boolean; error?: string }> {
    const { error } = await supabase.auth.resetPasswordForEmail(email)
    if (error) return { ok: false, error: error.message }
    return { ok: true }
  },

  async resendConfirmation(email: string): Promise<{ ok: boolean; error?: string }> {
    const { error } = await supabase.auth.resend({ type: 'signup', email })
    if (error) return { ok: false, error: error.message }
    return { ok: true }
  },

  async signInWithIdToken(provider: 'apple' | 'google', token: string, nonce?: string) {
    const { data, error } = await supabase.auth.signInWithIdToken({ provider, token, nonce })
    if (error) return { session: null, error: fromAuthError(error) }
    if (!data.session) return { session: null, error: { message: 'No session returned' } }
    return { session: toOurSession(data.session), error: null }
  },
}

// ─── DB helpers ───────────────────────────────────────────────────────────────
// The _token parameter is kept on all helpers for API compatibility with existing
// callers. The SDK manages auth state internally — the token is no longer needed.

// Operators recognised as PostgREST filter prefixes (e.g. "eq.value").
// Any unrecognised prefix is treated as part of the literal value and eq'd.
const POSTGREST_OPS = new Set(['eq','neq','gt','lt','gte','lte','like','ilike'])

function applyFilters(query: any, filters: Record<string, string>): any {
  for (const [col, val] of Object.entries(filters)) {
    const match = /^([a-z]+)\.(.+)$/.exec(val)
    const op = match?.[1]
    const v  = match?.[2]
    if (op && POSTGREST_OPS.has(op) && v !== undefined) {
      switch (op) {
        case 'eq':    query = query.eq(col, v);    break
        case 'neq':   query = query.neq(col, v);   break
        case 'gt':    query = query.gt(col, v);    break
        case 'lt':    query = query.lt(col, v);    break
        case 'gte':   query = query.gte(col, v);   break
        case 'lte':   query = query.lte(col, v);   break
        case 'like':  query = query.like(col, v);  break
        case 'ilike': query = query.ilike(col, v); break
      }
    } else {
      query = query.eq(col, val)
    }
  }
  return query
}

// Pass select:'col1,col2' in params to limit columns. Other keys are treated as
// PostgREST-style filters: e.g. { user_id: 'eq.abc', order: 'created_at.desc' }.
export async function dbQuery<T>(
  table: string,
  params: Record<string, string> = {},
  _token?: string,
): Promise<SupabaseResponse<T[]>> {
  try {
    const { order, select, limit, ...filters } = params
    let query: any = supabase.from(table).select(select ?? '*')
    query = applyFilters(query, filters)
    if (order) {
      const parts = order.split('.')
      query = query.order(parts[0], { ascending: parts[1] !== 'desc' })
    }
    if (limit) query = query.limit(parseInt(limit, 10))
    const { data, error } = await query
    if (error) return { data: null, error: fromPgError(error) }
    return { data: (data ?? []) as T[], error: null }
  } catch (err) {
    Sentry.captureException(err)
    return { data: null, error: { message: err instanceof Error ? err.message : 'Network error' } }
  }
}

export async function dbInsert<T>(
  table: string,
  body: object,
  _token?: string,
): Promise<SupabaseResponse<T>> {
  try {
    const { data, error } = await supabase.from(table).insert(body).select().single()
    if (error) return { data: null, error: fromPgError(error) }
    return { data: data as T, error: null }
  } catch (err) {
    Sentry.captureException(err)
    return { data: null, error: { message: err instanceof Error ? err.message : 'Network error' } }
  }
}

export async function dbUpdate<T>(
  table: string,
  id: string,
  body: object,
  _token?: string,
): Promise<SupabaseResponse<T>> {
  try {
    // .select() without .single() avoids PGRST116 when RLS filters to 0 rows;
    // a 0-row update returns {data:[], error:null} rather than an error.
    const { data: rows, error } = await supabase.from(table).update(body).eq('id', id).select()
    if (error) return { data: null, error: fromPgError(error) }
    return { data: (Array.isArray(rows) ? rows[0] ?? null : null) as T, error: null }
  } catch (err) {
    Sentry.captureException(err)
    return { data: null, error: { message: err instanceof Error ? err.message : 'Network error' } }
  }
}

export async function dbUpsert<T>(
  table: string,
  body: object,
  _token?: string,
): Promise<SupabaseResponse<T>> {
  try {
    const { data: rows, error } = await supabase.from(table).upsert(body).select()
    if (error) return { data: null, error: fromPgError(error) }
    return { data: (Array.isArray(rows) ? rows[0] ?? null : null) as T, error: null }
  } catch (err) {
    Sentry.captureException(err)
    return { data: null, error: { message: err instanceof Error ? err.message : 'Network error' } }
  }
}

export async function rpc<T>(
  fn: string,
  args: object,
  _token?: string,
): Promise<SupabaseResponse<T>> {
  try {
    const { data, error } = await supabase.rpc(fn, args)
    if (error) return { data: null, error: fromPgError(error) }
    return { data: data as T, error: null }
  } catch (err) {
    Sentry.captureException(err)
    return { data: null, error: { message: err instanceof Error ? err.message : 'Network error' } }
  }
}

// ─── File uploads ─────────────────────────────────────────────────────────────
export async function uploadProfilePhoto(
  userId: string,
  photoBase64: string,
  _token?: string,
): Promise<{ url: string; error?: string }> {
  try {
    const raw = (photoBase64.split(',')[1] || photoBase64).replace(/\s/g, '')
    if (!raw) return { url: '', error: 'Empty image data' }

    let binaryString: string
    try {
      binaryString = atob(raw)
    } catch {
      return { url: '', error: 'Invalid image encoding' }
    }

    const bytes = new Uint8Array(binaryString.length)
    for (let i = 0; i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i)
    }

    if (bytes.length > 5 * 1024 * 1024) {
      return { url: '', error: 'Image too large (max 5 MB)' }
    }
    if (bytes.length < 3 || bytes[0] !== 0xFF || bytes[1] !== 0xD8 || bytes[2] !== 0xFF) {
      return { url: '', error: 'Invalid image format. Please upload a JPEG photo.' }
    }

    const filepath = `users/${userId}/profile.jpg`

    const { error: uploadError } = await supabase.storage
      .from('authenticated')
      .upload(filepath, bytes, { contentType: 'image/jpeg', upsert: true })

    if (uploadError) return { url: '', error: `Upload failed: ${uploadError.message}` }

    // Return the storage path — callers generate short-lived signed URLs on demand.
    return { url: filepath }
  } catch (err) {
    return { url: '', error: err instanceof Error ? err.message : 'Upload failed' }
  }
}

export async function getShopsFromDB(_token?: string): Promise<SupabaseResponse<any[]>> {
  return dbQuery<any>('shops', { select: '*' })
}
