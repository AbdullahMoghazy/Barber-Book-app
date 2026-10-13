import React, {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
} from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { auth, dbInsert, dbQuery, dbUpdate, rpc } from '../lib/supabase'
import { isFailedBooking, isPendingCardBooking, needsPaymentResolution, type BookingPaymentMethod, type BookingPaymentStatus } from '../lib/bookingState'
import { scheduleBookingNotifications, cancelBookingNotifications, type ScheduledNotifIds } from '../lib/notifications'
import { useAuth } from './AuthContext'

function storageKey(userId: string): string { return `@shortcut/bookings_v2/${userId}` }
const MAX_LOCAL = 50

export interface Booking {
  id: string
  shopId: string
  barberId: string
  dateKey: string
  time: string
  durationMin: number
  serviceIds: string[]
  serviceLabels: string[]
  serviceLabel: string
  shopName: string
  barberName: string
  price: number
  createdAt: string
  status: 'confirmed' | 'cancelled' | 'completed'
  paymentStatus: BookingPaymentStatus
  paymentMethod: BookingPaymentMethod
  notifIds?: ScheduledNotifIds  // local-only, not synced to DB
}

interface NormalizedServices {
  serviceIds: string[]
  serviceLabels: string[]
  serviceLabel: string
}

interface RemoteBookingRow {
  id: string
  shop_id: string
  barber_id: string
  service_id?: string
  service_ids?: string
  service_label?: string
  shop_name?: string
  barber_name?: string
  booking_date: string
  booking_time?: string
  price?: number
  duration_min?: number
  created_at?: string
  status?: string
  payment_status?: string
  payment_method?: string
}

interface CreateBookingPayload {
  shopId: string
  barberId: string
  dateKey: string
  time: string
  shopName: string
  barberName: string
  serviceId?: string
  serviceIds?: string[]
  serviceLabel?: string
  serviceLabels?: string[]
  price?: number
  promoCode?: string
  useFreeFee?: boolean
  durationMin?: number
}

interface BookingContextValue {
  bookings: Booking[]
  lastBooking: Booking | null
  activeReservation: Booking | null
  hydrated: boolean
  syncError: boolean
  isSlotTaken: (shopId: string, barberId: string, dateKey: string, time: string, durationMin?: number) => boolean
  getAvailableSlots: (shopId: string, barberId: string, dateKey: string, candidates?: string[], durationMin?: number) => string[]
  createBooking: (payload: CreateBookingPayload) => Promise<{ ok: boolean; booking?: Booking; error?: string; freeFeesRemaining?: number | null }>
  createPendingBooking: (payload: CreateBookingPayload) => Promise<{ ok: boolean; bookingId?: string; error?: string }>
  cancelBooking: (id: string) => Promise<void>
  markBookingCancelled: (id: string) => void
  markBookingFailed: (id: string) => void
  markBookingRefundRequired: (id: string) => void
  refreshBookings: () => Promise<void>
}

interface CreateBookingRpcResult {
  ok: boolean
  error?: string
  free_fees_remaining?: number | null
  booking?: RemoteBookingRow
}

function timeStrToMinutes(time: string): number {
  const [h, m] = time.split(':').map(Number)
  return (h ?? 0) * 60 + (m ?? 0)
}

function normalizeServices(payload: any): NormalizedServices {
  const ids = payload.serviceIds?.length ? payload.serviceIds : payload.serviceId ? [payload.serviceId] : []
  const labels = payload.serviceLabels?.length ? payload.serviceLabels : payload.serviceLabel ? [payload.serviceLabel] : []
  return { serviceIds: ids, serviceLabels: labels, serviceLabel: labels.join(', ') || payload.serviceLabel || '' }
}

function remoteToLocal(row: RemoteBookingRow): Booking {
  const rawLabel = row.service_label ?? row.service_id ?? ''
  // Reconstruct serviceLabels from the joined service_label string.
  // createBooking and createPendingBooking store serviceLabels.join(', ') in service_label.
  const serviceLabels = rawLabel ? rawLabel.split(', ').filter(Boolean) : []
  return {
    id: row.id,
    shopId: row.shop_id,
    barberId: row.barber_id,
    dateKey: row.booking_date,
    time: row.booking_time?.slice(0, 5) ?? '',
    durationMin: row.duration_min ?? 30,
    serviceIds: row.service_ids
      ? row.service_ids.split(',').filter(Boolean)
      : row.service_id
        ? [row.service_id]
        : [],
    serviceLabels,
    serviceLabel: rawLabel,
    shopName: row.shop_name ?? row.shop_id,
    barberName: row.barber_name ?? row.barber_id,
    price: row.price ?? 0,
    createdAt: row.created_at ?? new Date().toISOString(),
    status: (row.status as any) ?? 'confirmed',
    paymentStatus: (row.payment_status as any) ?? 'pending',
    paymentMethod: (row.payment_method as BookingPaymentMethod | undefined) ?? 'cash',
  }
}

async function fetchRemoteBookings(userId: string): Promise<Booking[]> {
  const { data, error } = await dbQuery(
    'bookings',
    {
      user_id: `eq.${userId}`,
      select: 'id,shop_id,barber_id,service_id,service_ids,service_label,shop_name,barber_name,booking_date,booking_time,price,duration_min,created_at,status,payment_status,payment_method',
      order: 'created_at.desc',
      limit: '50',
    },
  )
  if (error) throw new Error(error.message)
  return ((data ?? []) as RemoteBookingRow[]).map(remoteToLocal)
}

const BookingContext = createContext<BookingContextValue | null>(null)

export function BookingProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth()
  const [bookings, setBookings] = useState<Booking[]>([])
  const [lastBooking, setLastBooking] = useState<Booking | null>(null)
  const [activeReservation, setActiveReservation] = useState<Booking | null>(null)
  const [hydrated, setHydrated] = useState(false)
  const [syncError, setSyncError] = useState(false)
  // Tracks user changes so we can wipe stale state when signing out / switching users.
  const lastUserIdRef = useRef<string | null>(null)
  // Backward-compatibility for locally-created bookings that may remain in
  // storage after upgrading from an older app build.
  const pendingCancelsRef  = useRef<Set<string>>(new Set())
  // Tracks the last value written to AsyncStorage so unchanged state is not re-written.
  const lastPersistedRef   = useRef<string>('')

  // Wipe in-memory state on user change (including sign-out → null).
  useEffect(() => {
    const currentId = user?.id ?? null
    if (lastUserIdRef.current !== null && lastUserIdRef.current !== currentId) {
      setBookings([])
      setLastBooking(null)
      setActiveReservation(null)
      pendingCancelsRef.current.clear()
    }
    lastUserIdRef.current = currentId
  }, [user?.id])

  // Step 1: Load from AsyncStorage (instant)
  useEffect(() => {
    const uid = user?.id
    if (!uid) {
      setHydrated(true)
      return
    }
    AsyncStorage.getItem(storageKey(uid))
      .then(raw => {
        if (raw) {
          const parsed = JSON.parse(raw)
          setBookings(parsed.bookings ?? [])
          setLastBooking(parsed.lastBooking ?? null)
          setActiveReservation(parsed.activeReservation ?? null)
        }
      })
      .catch(() => {})
      .finally(() => setHydrated(true))
  }, [user?.id])

  // Step 2: Sync from Supabase after hydration and on user change.
  useEffect(() => {
    if (!hydrated) return
    if (!user?.id) return  // no signed-in user → nothing to sync
    let cancelled = false
    async function sync() {
      try {
        const session = await auth.getSession()
        if (!session) return
        const remote = await fetchRemoteBookings(session.user.id)
        if (cancelled) return
        setBookings(prev => {
          const remoteIds = new Set(remote.map(b => b.id))
          const pending = prev.filter(b => b.id.startsWith('local-') && !remoteIds.has(b.id))
          return [...remote, ...pending]
            .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
            .slice(0, MAX_LOCAL)
        })
        const latest = remote.find(b =>
          b.status === 'confirmed' &&
          !isPendingCardBooking(b) &&
          !needsPaymentResolution(b) &&
          !isFailedBooking(b),
        )
        setLastBooking(latest ?? null)
        setSyncError(false)
      } catch (err) {
        if (!cancelled) setSyncError(true)
        if (typeof __DEV__ !== "undefined" && __DEV__) console.warn("[shortcut]", err)
      }
    }
    sync()
    return () => { cancelled = true }
  }, [hydrated, user?.id])

  // Persist on change — debounced 1500 ms and skipped when state is unchanged
  useEffect(() => {
    if (!hydrated) return
    const timer = setTimeout(() => {
      const uid = user?.id
      if (!uid) return
      const toWrite = JSON.stringify({ bookings: bookings.slice(0, MAX_LOCAL), lastBooking, activeReservation })
      if (toWrite === lastPersistedRef.current) return
      lastPersistedRef.current = toWrite
      AsyncStorage.setItem(storageKey(uid), toWrite).catch(() => {})
    }, 1500)
    return () => clearTimeout(timer)
  }, [bookings, lastBooking, activeReservation, hydrated, user?.id])

  const markBookingCancelled = useCallback((id: string) => {
    setBookings(prev => {
      const booking = prev.find(b => b.id === id)
      if (booking?.notifIds) cancelBookingNotifications(booking.notifIds).catch(() => {})
      return prev.map(b => b.id === id ? { ...b, status: 'cancelled' as const } : b)
    })
    setActiveReservation(prev => prev?.id === id ? null : prev)
    setLastBooking(prev => prev?.id === id ? { ...prev, status: 'cancelled' as const } : prev)
  }, [])

  const isSlotTaken = useCallback(
    (shopId: string, barberId: string, dateKey: string, time: string, durationMin = 30) => {
      const newStart = timeStrToMinutes(time)
      const newEnd = newStart + Math.max(30, durationMin)
      return bookings.some(b => {
        if (b.shopId !== shopId || b.barberId !== barberId || b.dateKey !== dateKey) return false
        if (b.status === 'cancelled') return false
        if (b.paymentMethod === 'card' && (
          b.paymentStatus === 'pending' ||
          b.paymentStatus === 'failed' ||
          b.paymentStatus === 'refund_required' ||
          b.paymentStatus === 'refunded'
        )) return false
        // Standard interval overlap: [newStart, newEnd) ∩ [bStart, bEnd) ≠ ∅
        const bStart = timeStrToMinutes(b.time)
        const bEnd = bStart + Math.max(30, b.durationMin ?? 30)
        return newStart < bEnd && bStart < newEnd
      })
    },
    [bookings],
  )

  const getAvailableSlots = useCallback(
    (shopId: string, barberId: string, dateKey: string, candidates?: string[], durationMin = 30) =>
      (candidates ?? []).filter(t => !isSlotTaken(shopId, barberId, dateKey, t, durationMin)),
    [isSlotTaken],
  )

  const createBooking = useCallback(async (payload: CreateBookingPayload) => {
    const { shopId, barberId, dateKey, time, shopName, barberName, price, promoCode, useFreeFee } = payload
    const { serviceIds, serviceLabels, serviceLabel } = normalizeServices(payload)
    const durationMin = Math.max(30, payload.durationMin ?? 30)

    if (isSlotTaken(shopId, barberId, dateKey, time, durationMin)) {
      return { ok: false, error: 'That time was just taken. Pick another slot.' }
    }

    try {
      const session = await auth.getSession()
      if (!session) return { ok: false, error: 'Please sign in to continue.' }

      const customerName = user?.name?.trim()
        || (session.user.email ? session.user.email.split('@')[0] : 'Guest')
      const { data, error } = await rpc<CreateBookingRpcResult>('create_cash_booking_with_benefits', {
        p_shop_id: shopId,
        p_barber_id: barberId,
        p_date_key: dateKey,
        p_slot: time,
        p_shop_name: shopName,
        p_barber_name: barberName,
        p_service_label: serviceLabel || serviceLabels.join(', '),
        p_service_ids: serviceIds.length ? serviceIds.join(',') : null,
        p_price: price ?? 0,
        p_customer_name: customerName,
        p_promo_code: promoCode?.trim() ? promoCode.trim().toUpperCase() : null,
        p_use_free_fee: !!useFreeFee,
        p_duration_min: durationMin,
      })
      if (error || !data?.ok || !data.booking) {
        return { ok: false, error: data?.error ?? error?.message ?? 'Could not confirm booking.' }
      }

      // Ensure duration_min from RPC response is mapped (remoteToLocal handles it)
      const booking = remoteToLocal({ ...data.booking, duration_min: durationMin })
      setBookings(prev => [booking, ...prev.filter((b) => b.id !== booking.id)].slice(0, MAX_LOCAL))
      setLastBooking(booking)
      setActiveReservation(booking)

      scheduleBookingNotifications({
        bookingId: booking.id,
        shopName,
        serviceLabel: booking.serviceLabel,
        dateKey,
        time,
      }).then(notifIds => {
        if (!(notifIds.confirmation || notifIds.thirtyMin || notifIds.tenMin)) return
        setBookings(prev => prev.map(b => b.id === booking.id ? { ...b, notifIds } : b))
        setLastBooking(prev => prev?.id === booking.id ? { ...prev, notifIds } : prev)
        setActiveReservation(prev => prev?.id === booking.id ? { ...prev, notifIds } : prev)
      }).catch(() => {})

      return { ok: true, booking, freeFeesRemaining: data.free_fees_remaining ?? null }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Could not confirm booking.' }
    }
  }, [isSlotTaken, user?.name])

  // Inserts a booking with payment_status='pending' and returns the server UUID
  // immediately. Does NOT call book_barber_slot — the slot is claimed by the
  // webhook (paymob-webhook) once the HMAC-verified payment confirmation arrives.
  // Used exclusively by the paid booking flow in PaymentScreen.
  const createPendingBooking = useCallback(async (payload: CreateBookingPayload) => {
    const { shopId, barberId, dateKey, time, shopName, barberName, price } = payload
    const { serviceIds, serviceLabels, serviceLabel } = normalizeServices(payload)
    const durationMin = Math.max(30, payload.durationMin ?? 30)
    try {
      const session = await auth.getSession()
      if (!session) return { ok: false, error: 'Please sign in to continue.' }
      const customerName = user?.name?.trim()
        || (session.user.email ? session.user.email.split('@')[0] : 'Guest')

      const { data, error } = await dbInsert<{ id: string }>('bookings', {
        shop_id:        shopId,
        barber_id:      barberId,
        service_id:     null,
        service_ids:    serviceIds.length ? serviceIds.join(',') : null,
        user_id:        session.user.id,
        customer_name:  customerName,
        shop_name:      shopName,
        barber_name:    barberName,
        service_label:  serviceLabel,
        booking_date:   dateKey,
        booking_time:   time,
        status:         'confirmed',
        price:          price ?? 0,
        duration_min:   durationMin,
        payment_method: 'card',
        payment_status: 'pending',
      })

      const serverRow = Array.isArray(data) ? data[0] : data
      if (error || !serverRow?.id) {
        return { ok: false, error: error?.message ?? 'Could not create booking.' }
      }

      const newBooking: Booking = {
        id: serverRow.id, shopId, barberId, dateKey, time,
        durationMin,
        serviceIds, serviceLabels,
        serviceLabel: serviceLabel || serviceLabels.join(', '),
        shopName, barberName, price: price ?? 0,
        createdAt: new Date().toISOString(),
        status: 'confirmed', paymentStatus: 'pending', paymentMethod: 'card',
      }
      setBookings(prev => [newBooking, ...prev].slice(0, MAX_LOCAL))

      return { ok: true, bookingId: serverRow.id }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Could not create booking.' }
    }
  }, [user?.name])

  // Called by PaymentScreen when polling confirms payment failed.
  // Updates local state so the ghost pending booking stops appearing as upcoming.
  // The DB row is already marked payment_status='failed' by the webhook.
  const markBookingFailed = useCallback((id: string) => {
    setBookings(prev => prev.map(b =>
      b.id === id ? { ...b, paymentStatus: 'failed' as const } : b,
    ))
    setActiveReservation(prev => prev?.id === id ? null : prev)
    setLastBooking(prev => prev?.id === id ? { ...prev!, paymentStatus: 'failed' as const } : prev)
  }, [])

  const markBookingRefundRequired = useCallback((id: string) => {
    setBookings(prev => prev.map(b =>
      b.id === id ? { ...b, paymentStatus: 'refund_required' as const } : b,
    ))
    setActiveReservation(prev => prev?.id === id ? null : prev)
    setLastBooking(prev => prev?.id === id ? { ...prev!, paymentStatus: 'refund_required' as const } : prev)
  }, [])

  const refreshBookings = useCallback(async () => {
    if (!user?.id) return
    try {
      const session = await auth.getSession()
      if (!session) return
      const remote = await fetchRemoteBookings(session.user.id)
      setBookings(prev => {
        const remoteIds = new Set(remote.map(b => b.id))
        const pending = prev.filter(b => b.id.startsWith('local-') && !remoteIds.has(b.id))
        return [...remote, ...pending]
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
          .slice(0, MAX_LOCAL)
      })
      const latest = remote.find(b =>
        b.status === 'confirmed' &&
        !isPendingCardBooking(b) &&
        !needsPaymentResolution(b) &&
        !isFailedBooking(b),
      )
      setLastBooking(latest ?? null)
      setSyncError(false)
    } catch { setSyncError(true) }
  }, [user?.id])

  const cancelBooking = useCallback(async (id: string): Promise<void> => {
    const originalBooking = bookings.find(b => b.id === id) ?? null
    const hadActiveReservation = activeReservation?.id === id
    const hadLastBooking = lastBooking?.id === id

    markBookingCancelled(id)
    if (id.startsWith('local-')) { pendingCancelsRef.current.add(id); return }

    try {
      const session = await auth.getSession()
      if (!session) throw new Error('Session expired. Please sign in again.')
      const { error } = await dbUpdate('bookings', id, { status: 'cancelled' })
      if (error) throw new Error(error.message)
      await rpc('release_barber_slot_for_booking', { p_booking_id: id }).catch(() => {})
    } catch (err) {
      if (originalBooking) {
        setBookings(prev => prev.map(b => b.id === id ? originalBooking : b))
        if (hadActiveReservation) setActiveReservation(originalBooking)
        if (hadLastBooking) setLastBooking(originalBooking)
      }
      if (typeof __DEV__ !== 'undefined' && __DEV__) console.warn('[shortcut]', err)
      throw err
    }
  }, [activeReservation, bookings, lastBooking, markBookingCancelled])

  const value = useMemo<BookingContextValue>(() => ({
    bookings, lastBooking, activeReservation,
    isSlotTaken, getAvailableSlots, createBooking, createPendingBooking,
    cancelBooking, markBookingCancelled, markBookingFailed, markBookingRefundRequired, hydrated, syncError, refreshBookings,
  }), [bookings, lastBooking, activeReservation, isSlotTaken, getAvailableSlots, createBooking, createPendingBooking, cancelBooking, markBookingCancelled, markBookingFailed, markBookingRefundRequired, hydrated, syncError, refreshBookings])

  return <BookingContext.Provider value={value}>{children}</BookingContext.Provider>
}

export function useBooking(): BookingContextValue {
  const ctx = useContext(BookingContext)
  if (!ctx) throw new Error('useBooking must be used within BookingProvider')
  return ctx
}
