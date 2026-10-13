/**
 * Tests for the duration-aware booking system.
 *
 * Covers:
 *  1. Overlap detection (isSlotTaken logic)
 *  2. Duration blocking (multi-slot coverage)
 *  3. Closing-time cutoff (service must fit before close)
 *  4. Simultaneous booking race-condition behavior (client-side guard)
 *  5. Cancellation releasing a slot
 *  6. Rescheduling (old booking cancelled, new booking can claim slot)
 */

// ── Helpers (mirrors BookingContext.tsx) ──────────────────────────────────────

function timeStrToMinutes(t: string): number {
  const [h, m] = t.split(':').map(Number)
  return (h ?? 0) * 60 + (m ?? 0)
}

type BookingStatus = 'confirmed' | 'cancelled' | 'completed'
type PaymentStatus = 'pending' | 'paid' | 'failed' | 'refund_required' | 'refunded'
type PaymentMethod = 'cash' | 'card'

interface Booking {
  id: string
  shopId: string
  barberId: string
  dateKey: string
  time: string
  durationMin: number
  status: BookingStatus
  paymentStatus: PaymentStatus
  paymentMethod: PaymentMethod
}

function isSlotTaken(
  bookings: Booking[],
  shopId: string,
  barberId: string,
  dateKey: string,
  time: string,
  durationMin = 30,
): boolean {
  const newStart = timeStrToMinutes(time)
  const newEnd = newStart + Math.max(30, durationMin)
  return bookings.some(b => {
    if (b.shopId !== shopId || b.barberId !== barberId || b.dateKey !== dateKey) return false
    if (b.status === 'cancelled') return false
    if (
      b.paymentMethod === 'card' &&
      (b.paymentStatus === 'pending' ||
        b.paymentStatus === 'failed' ||
        b.paymentStatus === 'refund_required' ||
        b.paymentStatus === 'refunded')
    )
      return false
    const bStart = timeStrToMinutes(b.time)
    const bEnd = bStart + Math.max(30, b.durationMin ?? 30)
    return newStart < bEnd && bStart < newEnd
  })
}

// ── Slot-filtering helpers (mirrors getSlotsForBarber in LuxuryBookingScreen) ─

function slotToMin(slot: string): number {
  const [h, m] = slot.split(':').map(Number)
  return (h ?? 0) * 60 + (m ?? 0)
}

function minToSlot(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
}

function isStartUnavailable(
  slot: string,
  durMin: number,
  closingMin: number,
  bookedMap: Map<string, boolean>,
  localTaken: (s: string, d: number) => boolean,
): boolean {
  const startMin = slotToMin(slot)
  if (startMin + durMin > closingMin) return true
  const numSlots = Math.ceil(durMin / 30)
  for (let i = 0; i < numSlots; i++) {
    if (bookedMap.get(minToSlot(startMin + i * 30)) ?? false) return true
  }
  if (localTaken(slot, durMin)) return true
  return false
}

// ── Test data factories ───────────────────────────────────────────────────────

function makeBooking(overrides: Partial<Booking> & { id: string }): Booking {
  return {
    shopId: 'shop1',
    barberId: 'barber1',
    dateKey: '2026-06-01',
    time: '10:00',
    durationMin: 30,
    status: 'confirmed',
    paymentStatus: 'pending',
    paymentMethod: 'cash',
    ...overrides,
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// 1. Overlap detection
// ═══════════════════════════════════════════════════════════════════════════════

describe('isSlotTaken — overlap detection', () => {
  const existing = makeBooking({ id: 'b1', time: '14:00', durationMin: 60 })

  test('exact same start → taken', () => {
    expect(isSlotTaken([existing], 'shop1', 'barber1', '2026-06-01', '14:00', 30)).toBe(true)
  })

  test('start inside existing interval → taken', () => {
    // New booking at 14:30 for 30 min: [14:30, 15:00) ∩ [14:00, 15:00) ≠ ∅
    expect(isSlotTaken([existing], 'shop1', 'barber1', '2026-06-01', '14:30', 30)).toBe(true)
  })

  test('new booking that fully contains existing → taken', () => {
    // New booking at 13:30 for 120 min: [13:30, 15:30) ∩ [14:00, 15:00) ≠ ∅
    expect(isSlotTaken([existing], 'shop1', 'barber1', '2026-06-01', '13:30', 120)).toBe(true)
  })

  test('immediately after existing booking → free', () => {
    // Existing ends at 15:00; new starts at 15:00
    expect(isSlotTaken([existing], 'shop1', 'barber1', '2026-06-01', '15:00', 30)).toBe(false)
  })

  test('completely before existing → free', () => {
    // New booking at 12:00 for 30 min ends at 12:30, existing starts at 14:00
    expect(isSlotTaken([existing], 'shop1', 'barber1', '2026-06-01', '12:00', 30)).toBe(false)
  })

  test('different barber → free', () => {
    expect(isSlotTaken([existing], 'shop1', 'barber2', '2026-06-01', '14:00', 30)).toBe(false)
  })

  test('different shop → free', () => {
    expect(isSlotTaken([existing], 'shop2', 'barber1', '2026-06-01', '14:00', 30)).toBe(false)
  })

  test('different date → free', () => {
    expect(isSlotTaken([existing], 'shop1', 'barber1', '2026-06-02', '14:00', 30)).toBe(false)
  })
})

// ═══════════════════════════════════════════════════════════════════════════════
// 2. Duration blocking — multi-slot coverage
// ═══════════════════════════════════════════════════════════════════════════════

describe('isSlotTaken — duration blocking', () => {
  test('40-min haircut at 14:00 blocks 14:30 start for any service', () => {
    const haircut = makeBooking({ id: 'b1', time: '14:00', durationMin: 40 })
    // A new 30-min booking at 14:30 would start inside [14:00, 14:40)
    expect(isSlotTaken([haircut], 'shop1', 'barber1', '2026-06-01', '14:30', 30)).toBe(true)
  })

  test('40-min haircut at 14:00 does NOT block 15:00 start', () => {
    const haircut = makeBooking({ id: 'b1', time: '14:00', durationMin: 40 })
    // New booking at 15:00: [15:00, 15:30) ∩ [14:00, 14:40) = ∅
    expect(isSlotTaken([haircut], 'shop1', 'barber1', '2026-06-01', '15:00', 30)).toBe(false)
  })

  test('120-min keratin at 10:00 blocks all slots through 10:00–11:30', () => {
    const keratin = makeBooking({ id: 'b1', time: '10:00', durationMin: 120 })
    for (const t of ['10:00', '10:30', '11:00', '11:30']) {
      expect(isSlotTaken([keratin], 'shop1', 'barber1', '2026-06-01', t, 30)).toBe(true)
    }
  })

  test('120-min keratin at 10:00 does NOT block 12:00', () => {
    const keratin = makeBooking({ id: 'b1', time: '10:00', durationMin: 120 })
    expect(isSlotTaken([keratin], 'shop1', 'barber1', '2026-06-01', '12:00', 30)).toBe(false)
  })

  test('two adjacent 30-min bookings block the middle gap correctly', () => {
    const b1 = makeBooking({ id: 'b1', time: '09:00', durationMin: 30 })
    const b2 = makeBooking({ id: 'b2', time: '10:00', durationMin: 30 })
    // 09:30 is free between the two bookings
    expect(isSlotTaken([b1, b2], 'shop1', 'barber1', '2026-06-01', '09:30', 30)).toBe(false)
  })
})

// ═══════════════════════════════════════════════════════════════════════════════
// 3. Closing-time cutoff (via isStartUnavailable)
// ═══════════════════════════════════════════════════════════════════════════════

describe('isStartUnavailable — closing-time cutoff', () => {
  const closingMin = 21 * 60 // 21:00
  const emptyMap = new Map<string, boolean>()
  const noLocalTaken = () => false

  test('30-min service: last allowed start is 20:30', () => {
    expect(isStartUnavailable('20:30', 30, closingMin, emptyMap, noLocalTaken)).toBe(false)
    expect(isStartUnavailable('21:00', 30, closingMin, emptyMap, noLocalTaken)).toBe(true)
  })

  test('40-min haircut: last allowed start is 20:00 (40 min from 20:20 overshoots)', () => {
    expect(isStartUnavailable('20:00', 40, closingMin, emptyMap, noLocalTaken)).toBe(false)
    expect(isStartUnavailable('20:30', 40, closingMin, emptyMap, noLocalTaken)).toBe(true)
  })

  test('90-min color: last allowed start is 19:30', () => {
    expect(isStartUnavailable('19:30', 90, closingMin, emptyMap, noLocalTaken)).toBe(false)
    expect(isStartUnavailable('20:00', 90, closingMin, emptyMap, noLocalTaken)).toBe(true)
  })

  test('120-min keratin: last allowed start is 19:00', () => {
    expect(isStartUnavailable('19:00', 120, closingMin, emptyMap, noLocalTaken)).toBe(false)
    expect(isStartUnavailable('19:30', 120, closingMin, emptyMap, noLocalTaken)).toBe(true)
  })
})

// ═══════════════════════════════════════════════════════════════════════════════
// 4. bookedMap blocks covered slots (server-side barber_availability mirror)
// ═══════════════════════════════════════════════════════════════════════════════

describe('isStartUnavailable — bookedMap coverage', () => {
  const closingMin = 21 * 60
  const noLocalTaken = () => false

  test('start slot marked booked → unavailable', () => {
    const map = new Map([['14:00', true]])
    expect(isStartUnavailable('14:00', 30, closingMin, map, noLocalTaken)).toBe(true)
  })

  test('intermediate slot booked → start is unavailable for longer service', () => {
    // 14:30 is booked; trying to start a 60-min service at 14:00 covers 14:00+14:30
    const map = new Map([['14:30', true]])
    expect(isStartUnavailable('14:00', 60, closingMin, map, noLocalTaken)).toBe(true)
  })

  test('only slot after coverage is booked → start is still available', () => {
    // 15:00 booked; 60-min service at 14:00 covers 14:00 and 14:30 only
    const map = new Map([['15:00', true]])
    expect(isStartUnavailable('14:00', 60, closingMin, map, noLocalTaken)).toBe(false)
  })

  test('none of the covered slots booked → available', () => {
    const map = new Map<string, boolean>()
    expect(isStartUnavailable('14:00', 60, closingMin, map, noLocalTaken)).toBe(false)
  })
})

// ═══════════════════════════════════════════════════════════════════════════════
// 5. Simultaneous booking — client-side race guard
// ═══════════════════════════════════════════════════════════════════════════════

describe('simultaneous booking — client-side guard', () => {
  test('after first booking is locally stored, same slot is blocked for second attempt', () => {
    const firstBooking = makeBooking({ id: 'b1', time: '14:00', durationMin: 60 })
    const bookings: Booking[] = [firstBooking]
    // Second user tries the same slot (same session, e.g. rapid double-tap)
    expect(isSlotTaken(bookings, 'shop1', 'barber1', '2026-06-01', '14:00', 30)).toBe(true)
  })

  test('card booking with pending status is excluded from local conflict check', () => {
    // Pending card bookings (not yet paid) must NOT block the slot locally —
    // the slot isn't reserved until the webhook confirms payment.
    const pendingCard = makeBooking({
      id: 'b1',
      time: '14:00',
      durationMin: 30,
      paymentMethod: 'card',
      paymentStatus: 'pending',
    })
    expect(isSlotTaken([pendingCard], 'shop1', 'barber1', '2026-06-01', '14:00', 30)).toBe(false)
  })

  test('failed card payment does not hold the slot', () => {
    const failedCard = makeBooking({
      id: 'b1',
      time: '14:00',
      durationMin: 30,
      paymentMethod: 'card',
      paymentStatus: 'failed',
    })
    expect(isSlotTaken([failedCard], 'shop1', 'barber1', '2026-06-01', '14:00', 30)).toBe(false)
  })

  test('paid card booking holds the slot', () => {
    const paidCard = makeBooking({
      id: 'b1',
      time: '14:00',
      durationMin: 60,
      paymentMethod: 'card',
      paymentStatus: 'paid',
      status: 'confirmed',
    })
    expect(isSlotTaken([paidCard], 'shop1', 'barber1', '2026-06-01', '14:00', 30)).toBe(true)
  })
})

// ═══════════════════════════════════════════════════════════════════════════════
// 6. Cancellation releases slot
// ═══════════════════════════════════════════════════════════════════════════════

describe('cancellation releases slot', () => {
  test('cancelled booking does not block the slot', () => {
    const cancelled = makeBooking({ id: 'b1', time: '14:00', durationMin: 60, status: 'cancelled' })
    expect(isSlotTaken([cancelled], 'shop1', 'barber1', '2026-06-01', '14:00', 30)).toBe(false)
  })

  test('cancelling then re-booking same slot is allowed', () => {
    const cancelled = makeBooking({ id: 'b1', time: '14:00', durationMin: 60, status: 'cancelled' })
    const bookings: Booking[] = [cancelled]
    // Slot is free after cancellation
    expect(isSlotTaken(bookings, 'shop1', 'barber1', '2026-06-01', '14:00', 60)).toBe(false)
    // New booking now in state
    const newBooking = makeBooking({ id: 'b2', time: '14:00', durationMin: 60 })
    bookings.push(newBooking)
    // Now it's taken again
    expect(isSlotTaken(bookings, 'shop1', 'barber1', '2026-06-01', '14:00', 30)).toBe(true)
  })

  test('only the cancelled booking is released — other barber slots unaffected', () => {
    const cancelled = makeBooking({ id: 'b1', time: '14:00', durationMin: 60, status: 'cancelled' })
    const active = makeBooking({ id: 'b2', barberId: 'barber2', time: '14:00', durationMin: 60 })
    expect(isSlotTaken([cancelled, active], 'shop1', 'barber1', '2026-06-01', '14:00', 30)).toBe(false)
    expect(isSlotTaken([cancelled, active], 'shop1', 'barber2', '2026-06-01', '14:00', 30)).toBe(true)
  })
})

// ═══════════════════════════════════════════════════════════════════════════════
// 7. Rescheduling — old slot freed, new slot claimed
// ═══════════════════════════════════════════════════════════════════════════════

describe('rescheduling', () => {
  test('after rescheduling, old slot is free and new slot is taken', () => {
    // Simulate rescheduling: cancel old, add new
    const old = makeBooking({ id: 'b1', time: '10:00', durationMin: 60 })
    const bookings: Booking[] = [old]

    // Old slot is taken
    expect(isSlotTaken(bookings, 'shop1', 'barber1', '2026-06-01', '10:00', 30)).toBe(true)

    // Cancel old booking (mark as cancelled)
    bookings[0] = { ...old, status: 'cancelled' }

    // Old slot is now free
    expect(isSlotTaken(bookings, 'shop1', 'barber1', '2026-06-01', '10:00', 30)).toBe(false)

    // New booking at different time
    const rescheduled = makeBooking({ id: 'b2', time: '11:00', durationMin: 60 })
    bookings.push(rescheduled)

    // Old slot still free
    expect(isSlotTaken(bookings, 'shop1', 'barber1', '2026-06-01', '10:00', 30)).toBe(false)
    // New slot taken
    expect(isSlotTaken(bookings, 'shop1', 'barber1', '2026-06-01', '11:00', 30)).toBe(true)
    expect(isSlotTaken(bookings, 'shop1', 'barber1', '2026-06-01', '11:30', 30)).toBe(true)
    // Slot after new booking is free
    expect(isSlotTaken(bookings, 'shop1', 'barber1', '2026-06-01', '12:00', 30)).toBe(false)
  })

  test('rescheduling frees adjacent slots blocked by the original long service', () => {
    const keratin = makeBooking({ id: 'b1', time: '09:00', durationMin: 120 })
    const bookings: Booking[] = [keratin]

    // All slots 09:00–10:30 blocked
    expect(isSlotTaken(bookings, 'shop1', 'barber1', '2026-06-01', '09:30', 30)).toBe(true)
    expect(isSlotTaken(bookings, 'shop1', 'barber1', '2026-06-01', '10:00', 30)).toBe(true)

    // Cancel (reschedule out)
    bookings[0] = { ...keratin, status: 'cancelled' }

    // All those slots free now
    expect(isSlotTaken(bookings, 'shop1', 'barber1', '2026-06-01', '09:30', 30)).toBe(false)
    expect(isSlotTaken(bookings, 'shop1', 'barber1', '2026-06-01', '10:00', 30)).toBe(false)
  })
})

// ═══════════════════════════════════════════════════════════════════════════════
// 8. Edge cases
// ═══════════════════════════════════════════════════════════════════════════════

describe('edge cases', () => {
  test('empty bookings list → never taken', () => {
    expect(isSlotTaken([], 'shop1', 'barber1', '2026-06-01', '10:00', 60)).toBe(false)
  })

  test('durationMin defaults to 30 when not provided', () => {
    const b = makeBooking({ id: 'b1', time: '10:00', durationMin: 30 })
    expect(isSlotTaken([b], 'shop1', 'barber1', '2026-06-01', '10:00')).toBe(true)
  })

  test('services shorter than 30 min are treated as 30 min minimum', () => {
    // A 20-min lineup treated as 30 min
    const b = makeBooking({ id: 'b1', time: '10:00', durationMin: 20 })
    // At 10:00 for 30 min (minimum) — still overlaps
    expect(isSlotTaken([b], 'shop1', 'barber1', '2026-06-01', '10:00', 20)).toBe(true)
    // 10:20 (or anything before 10:30) would still overlap with the 30-min minimum
    expect(isSlotTaken([b], 'shop1', 'barber1', '2026-06-01', '10:20', 20)).toBe(true)
    // 10:30 is free since the booking was treated as ending at 10:30
    expect(isSlotTaken([b], 'shop1', 'barber1', '2026-06-01', '10:30', 30)).toBe(false)
  })
})
