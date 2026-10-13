import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { AppState, type AppStateStatus } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { loadShops, setShopCache } from '../data/shops'
import type { Shop } from '../data/shops'

const BACKGROUND_REFRESH_MS = 5 * 60 * 1000 // re-fetch if app was backgrounded ≥5 min
const SHOPS_CACHE_KEY = '@shortcut/shops_cache_v1'

interface ShopsContextValue {
  shops: Shop[]
  loading: boolean
  refresh: () => Promise<void>
}

const ShopsContext = createContext<ShopsContextValue | null>(null)

export function ShopsProvider({ children }: { children: React.ReactNode }) {
  const [shops, setShops] = useState<Shop[]>([])
  const [loading, setLoading] = useState(false)
  const fetchId = useRef(0)
  const lastFetchAt = useRef(0)

  const fetch = useCallback(async () => {
    setLoading(true)
    const id = ++fetchId.current
    try {
      const fresh = await loadShops()
      if (id === fetchId.current) {
        setShops(fresh)
        setShopCache(fresh)
        lastFetchAt.current = Date.now()
        await AsyncStorage.setItem(SHOPS_CACHE_KEY, JSON.stringify(fresh)).catch(() => {})
      }
    } catch {
      // Preserve the last good payload instead of blanking the app on transient failures.
    } finally {
      if (id === fetchId.current) setLoading(false)
    }
  }, [])

  // Hydrate from cache first so the app has data before the network returns.
  useEffect(() => {
    let cancelled = false
    AsyncStorage.getItem(SHOPS_CACHE_KEY)
      .then(raw => {
        if (!raw || cancelled) return
        const cached = JSON.parse(raw) as Shop[]
        setShops(cached)
        setShopCache(cached)
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) void fetch()
      })
    return () => { cancelled = true }
  }, [fetch])

  // Re-fetch when app returns to foreground after ≥5 minutes
  useEffect(() => {
    const handleAppState = (next: AppStateStatus) => {
      if (next === 'active' && Date.now() - lastFetchAt.current >= BACKGROUND_REFRESH_MS) {
        fetch()
      }
    }
    const sub = AppState.addEventListener('change', handleAppState)
    return () => sub.remove()
  }, [fetch])

  const value = useMemo(
    () => ({ shops, loading, refresh: fetch }),
    [shops, loading, fetch],
  )

  return (
    <ShopsContext.Provider value={value}>
      {children}
    </ShopsContext.Provider>
  )
}

export function useShops(): ShopsContextValue {
  const ctx = useContext(ShopsContext)
  if (!ctx) throw new Error('useShops must be used within ShopsProvider')
  return ctx
}
