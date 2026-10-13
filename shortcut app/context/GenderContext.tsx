import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { auth, dbQuery, dbUpsert } from '../lib/supabase'

export type Gender = 'male' | 'female'

interface GenderContextValue {
  gender: Gender
  setGender: (g: Gender) => void
  isMale: boolean
  isFemale: boolean
}

const GenderContext = createContext<GenderContextValue | null>(null)

const STORAGE_KEY = '@shortcut/gender'

export function GenderProvider({ children }: { children: React.ReactNode }) {
  const [gender, setGenderState] = useState<Gender>('male')

  // Load: server preference takes priority over local cache
  useEffect(() => {
    async function load() {
      // Start with local cache for instant UI
      const local = await AsyncStorage.getItem(STORAGE_KEY).catch(() => null)
      if (local === 'male' || local === 'female') setGenderState(local)

      // Then check if the user has a server-side preference
      try {
        const session = await auth.getSession()
        if (!session) return
        const { data } = await dbQuery<{ gender: string }>(
          'user_preferences',
          { user_id: `eq.${session.user.id}` },
          session.access_token,
        )
        const serverGender = data?.[0]?.gender
        if (serverGender === 'male' || serverGender === 'female') {
          setGenderState(serverGender)
          await AsyncStorage.setItem(STORAGE_KEY, serverGender).catch(() => {})
        }
      } catch (err) { if (typeof __DEV__ !== "undefined" && __DEV__) console.warn("[shortcut]", err) }
    }
    load()
  }, [])

  const setGender = useCallback((g: Gender) => {
    setGenderState(g)
    AsyncStorage.setItem(STORAGE_KEY, g).catch(() => {})

    // Persist to server — upsert so repeated changes don't 409 conflict
    auth.getSession().then((session) => {
      if (!session) return
      dbUpsert(
        'user_preferences',
        { user_id: session.user.id, gender: g, updated_at: new Date().toISOString() },
        session.access_token,
      ).catch(() => {})
    }).catch(() => {})
  }, [])

  const value = useMemo<GenderContextValue>(
    () => ({
      gender,
      setGender,
      isMale: gender === 'male',
      isFemale: gender === 'female',
    }),
    [gender, setGender],
  )

  return <GenderContext.Provider value={value}>{children}</GenderContext.Provider>
}

export function useGender(): GenderContextValue {
  const ctx = useContext(GenderContext)
  if (!ctx) throw new Error('useGender must be used inside GenderProvider')
  return ctx
}
