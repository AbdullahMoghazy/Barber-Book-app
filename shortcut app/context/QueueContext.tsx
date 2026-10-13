import React, {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
} from 'react'
import { AppState } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { auth, rpc, supabase } from '../lib/supabase'

export interface QueueEntry {
  id: string
  shopId: string
  shopName: string
  position: number
  status: 'waiting' | 'almost' | 'ready' | 'done' | 'cancelled'
  joinedAt: string
  isGuest: boolean
  guestName?: string
  guestPhone?: string
}

export interface QueueMap {
  [shopId: string]: { count: number; avgWaitMin: number }
}

interface QueueContextValue {
  activeQueue: QueueEntry | null
  queueMap: QueueMap
  joinQueue: (shopId: string, shopName: string) => Promise<void>
  joinQueueAsGuest: (shopId: string, shopName: string, name: string, phone: string) => Promise<{ ok: boolean; error?: string }>
  leaveQueue: () => Promise<void>
  refresh: () => Promise<void>
  startPolling: () => void
  stopPolling: () => void
}

const QueueContext = createContext<QueueContextValue | null>(null)
const QUEUE_ENTRY_KEY = '@shortcut/active_queue_entry'
const AVG_SERVICE_MIN = 20   // assumed average service time per person for ETA
const QUEUE_MAP_POLL_MS = 60_000

async function persistEntry(entry: QueueEntry | null) {
  try {
    if (entry) await AsyncStorage.setItem(QUEUE_ENTRY_KEY, JSON.stringify(entry))
    else await AsyncStorage.removeItem(QUEUE_ENTRY_KEY)
  } catch { /* non-fatal */ }
}

async function loadPersistedEntry(): Promise<QueueEntry | null> {
  try {
    const raw = await AsyncStorage.getItem(QUEUE_ENTRY_KEY)
    if (!raw) return null
    const entry = JSON.parse(raw) as QueueEntry
    if (entry.status === 'done' || entry.status === 'cancelled') return null
    return entry
  } catch { return null }
}

export function QueueProvider({ children }: { children: React.ReactNode }) {
  const [activeQueue, setActiveQueue] = useState<QueueEntry | null>(null)
  const [queueMap, setQueueMap]       = useState<QueueMap>({})
  const queueMapRef         = useRef<ReturnType<typeof setInterval> | null>(null)
  const mountedRef          = useRef(true)
  const activeQueueRef      = useRef<QueueEntry | null>(null)
  const pollingEnabledRef   = useRef(false)
  const subscriptionRef       = useRef<RealtimeChannel | null>(null)
  const isFetchingQueueMapRef = useRef(false)
  const isFetchingEntryRef    = useRef(false)
  activeQueueRef.current = activeQueue

  // ── queueMap: fetch live counts for all shops every 30s ────────────────────
  const fetchQueueMap = useCallback(async () => {
    if (isFetchingQueueMapRef.current || !mountedRef.current) return
    isFetchingQueueMapRef.current = true
    try {
      const { data, error } = await rpc<{ shop_id: string; waiting_count: number }[]>(
        'get_all_queue_counts', {},
      )
      if (!mountedRef.current || error || !data) return

      const rows = Array.isArray(data) ? data : [data]
      const next: QueueMap = {}
      for (const row of rows) {
        if (row?.shop_id != null) {
          next[row.shop_id] = {
            count: row.waiting_count ?? 0,
            avgWaitMin: (row.waiting_count ?? 0) * AVG_SERVICE_MIN,
          }
        }
      }
      // Skip update if counts haven't changed
      setQueueMap(prev => {
        const prevKeys = Object.keys(prev)
        const nextKeys = Object.keys(next)
        if (prevKeys.length !== nextKeys.length) return next
        for (const k of nextKeys) {
          if (prev[k]?.count !== next[k]?.count) return next
        }
        return prev
      })
    } catch { /* non-fatal — stale counts are fine */ }
    finally { isFetchingQueueMapRef.current = false }
  }, [])

  const startPolling = useCallback(() => {
    pollingEnabledRef.current = true
    if (queueMapRef.current) return
    fetchQueueMap()
    queueMapRef.current = setInterval(() => {
      if (AppState.currentState !== 'active') return
      if (!pollingEnabledRef.current) return
      fetchQueueMap()
    }, QUEUE_MAP_POLL_MS)
  }, [fetchQueueMap])

  const stopPolling = useCallback(() => {
    pollingEnabledRef.current = false
    if (queueMapRef.current) {
      clearInterval(queueMapRef.current)
      queueMapRef.current = null
    }
  }, [])

  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active' && (pollingEnabledRef.current || !!activeQueueRef.current)) {
        fetchQueueMap()
      }
    })
    return () => {
      if (queueMapRef.current) clearInterval(queueMapRef.current)
      sub.remove()
    }
  }, [fetchQueueMap])

  // ── Realtime subscription for active queue entry ────────────────────────────
  const clearRealtime = useCallback(() => {
    if (subscriptionRef.current) {
      supabase.removeChannel(subscriptionRef.current)
      subscriptionRef.current = null
    }
  }, [])

  const startRealtime = useCallback((entryId: string) => {
    clearRealtime()
    const channel = supabase
      .channel(`queue_entry_${entryId}`)
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'queue_entries',
        filter: `id=eq.${entryId}`,
      }, (payload) => {
        if (!mountedRef.current) return
        const row = payload.new as { position: number; status: string }
        if (row.status === 'done' || row.status === 'cancelled') {
          clearRealtime()
          setActiveQueue(null)
          persistEntry(null)
          fetchQueueMap()
        } else {
          setActiveQueue(prev => {
            if (!prev) return prev
            const updated: QueueEntry = {
              ...prev,
              position: row.position,
              status: row.status as QueueEntry['status'],
            }
            persistEntry(updated)
            return updated
          })
        }
      })
      .subscribe()
    subscriptionRef.current = channel
  }, [clearRealtime, fetchQueueMap])

  // ── On-demand entry fetch — used by refresh() and on foreground return ──────
  const fetchEntry = useCallback(async (entryId: string) => {
    if (isFetchingEntryRef.current || !mountedRef.current) return
    isFetchingEntryRef.current = true
    try {
      const current = activeQueueRef.current
      const { data, error } = await rpc<{
        ok: boolean; id: string; shop_id: string; shop_name: string;
        position: number; status: string; joined_at: string
      }>('get_queue_entry', {
        p_entry_id: entryId,
        p_guest_phone: current?.isGuest ? current.guestPhone ?? null : null,
      })
      if (!mountedRef.current || error || !data?.ok) return
      if (data.status === 'done' || data.status === 'cancelled') {
        clearRealtime()
        setActiveQueue(null)
        await persistEntry(null)
        fetchQueueMap()
      } else {
        const updated: QueueEntry = {
          id: data.id, shopId: data.shop_id, shopName: data.shop_name,
          position: data.position,
          status: data.status as QueueEntry['status'],
          joinedAt: data.joined_at,
          isGuest: current?.isGuest ?? false,
          guestName: current?.guestName,
          guestPhone: current?.guestPhone,
        }
        setActiveQueue(updated)
        await persistEntry(updated)
      }
    } catch { /* non-fatal */ }
    finally { isFetchingEntryRef.current = false }
  }, [clearRealtime, fetchQueueMap])

  // Restore persisted entry on mount and clean up on unmount
  useEffect(() => {
    mountedRef.current = true
    loadPersistedEntry().then(entry => {
      if (entry && mountedRef.current) {
        activeQueueRef.current = entry
        setActiveQueue(entry)
        startRealtime(entry.id)
        fetchEntry(entry.id)
      }
    })
    return () => {
      mountedRef.current = false
      clearRealtime()
    }
  }, [clearRealtime, fetchEntry, startRealtime])

  // Re-subscribe and re-fetch when returning from background (Realtime drops while backgrounded)
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active' && activeQueueRef.current) {
        fetchEntry(activeQueueRef.current.id)
        startRealtime(activeQueueRef.current.id)
      }
    })
    return () => sub.remove()
  }, [fetchEntry, startRealtime])

  const joinQueue = useCallback(async (shopId: string, shopName: string) => {
    const session = await auth.getSession()
    if (!session) throw new Error('Please sign in to join the queue.')
    const { data, error } = await rpc<{
      ok: boolean; entry_id: string; position: number; status: string; joined_at: string; error?: string
    }>('join_queue_authed', { p_shop_id: shopId, p_shop_name: shopName })
    if (error) throw new Error(error.message)
    if (!data?.ok) throw new Error(data?.error || 'Could not join queue.')
    const entry: QueueEntry = {
      id: data.entry_id, shopId, shopName, position: data.position,
      status: data.status as QueueEntry['status'],
      joinedAt: data.joined_at, isGuest: false,
    }
    setActiveQueue(entry)
    await persistEntry(entry)
    startRealtime(entry.id)
    fetchQueueMap()
  }, [startRealtime, fetchQueueMap])

  const joinQueueAsGuest = useCallback(async (
    shopId: string, shopName: string, name: string, phone: string,
  ): Promise<{ ok: boolean; error?: string }> => {
    const { data, error } = await rpc<{
      ok: boolean; entry_id: string; position: number; status: string; joined_at: string; error?: string
    }>('join_queue_guest', { p_shop_id: shopId, p_shop_name: shopName, p_name: name, p_phone: phone })
    if (error) return { ok: false, error: error.message }
    if (!data?.ok) return { ok: false, error: data?.error || 'Could not join queue.' }
    const entry: QueueEntry = {
      id: data.entry_id, shopId, shopName, position: data.position,
      status: data.status as QueueEntry['status'],
      joinedAt: data.joined_at, isGuest: true, guestName: name.trim(), guestPhone: phone.trim(),
    }
    setActiveQueue(entry)
    await persistEntry(entry)
    startRealtime(entry.id)
    fetchQueueMap()
    return { ok: true }
  }, [startRealtime, fetchQueueMap])

  const leaveQueue = useCallback(async () => {
    const current = activeQueueRef.current
    if (!current) return
    clearRealtime()
    const { data, error } = await rpc<{ ok: boolean; already?: boolean; error?: string }>(
      'leave_queue_entry',
      {
        p_entry_id: current.id,
        p_guest_phone: current.isGuest ? current.guestPhone ?? null : null,
      },
    )
    if (error || !data?.ok) {
      startRealtime(current.id)
      throw new Error(data?.error || error?.message || 'Could not leave queue.')
    }
    setActiveQueue(null)
    await persistEntry(null)
    fetchQueueMap()
  }, [clearRealtime, fetchQueueMap, startRealtime])

  const refresh = useCallback(async () => {
    await Promise.all([
      activeQueueRef.current ? fetchEntry(activeQueueRef.current.id) : Promise.resolve(),
      fetchQueueMap(),
    ])
  }, [fetchEntry, fetchQueueMap])

  const value = useMemo(
    () => ({ activeQueue, queueMap, joinQueue, joinQueueAsGuest, leaveQueue, refresh, startPolling, stopPolling }),
    [activeQueue, queueMap, joinQueue, joinQueueAsGuest, leaveQueue, refresh, startPolling, stopPolling],
  )

  return (
    <QueueContext.Provider value={value}>
      {children}
    </QueueContext.Provider>
  )
}

export function useQueue(): QueueContextValue {
  const ctx = useContext(QueueContext)
  if (!ctx) throw new Error('useQueue must be inside QueueProvider')
  return ctx
}
