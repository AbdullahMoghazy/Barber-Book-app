// supabase/functions/cancel-booking/index.ts
//
// Cancellation policy (2 tiers, no cash refunds):
//   > 1 hour before  → generate a personal promo credit code for the deposit
//   ≤ 1 hour before  → cancel with no credit (user was warned in the UI)
//
// Flow:
//   1. Verify auth + ownership
//   2. Compute policy based on booking time
//   3. If promo_credit → insert a user-scoped promo_code row
//   4. Set booking.status = 'cancelled'
//   5. Release the barber slot (best-effort)

import { serve } from 'https://deno.land/std@0.224.0/http/server.ts'

const SUPABASE_URL     = Deno.env.get('SUPABASE_URL')!
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
// Anon key is used only for JWT verification — never for privileged data access.
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!

// Fail fast at startup if ALLOWED_ORIGIN is missing — a wildcard fallback would
// let any website trigger cancellations on behalf of a logged-in user.
const ALLOWED_ORIGIN = Deno.env.get('ALLOWED_ORIGIN')
if (!ALLOWED_ORIGIN) throw new Error('[cancel-booking] ALLOWED_ORIGIN env var is required')

const CORS = {
  'Access-Control-Allow-Origin':  ALLOWED_ORIGIN,
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
}

// Cairo timezone offset (EET = UTC+2 in winter, UTC+3 in summer).
// Set CANCEL_TIMEZONE_OFFSET in edge function secrets instead of redeploying
// when DST changes: e.g. '+02:00' (Nov–Apr) or '+03:00' (Apr–Oct).
const SHOP_TIMEZONE_OFFSET = Deno.env.get('CANCEL_TIMEZONE_OFFSET') ?? '+02:00'

const CREDIT_WINDOW_MIN = 60  // must match cancellationRules.ts

type RefundType = 'promo_credit' | 'none'

function policyFor(reservationTime: Date): RefundType {
  const minutesBefore = (reservationTime.getTime() - Date.now()) / 60_000
  return minutesBefore > CREDIT_WINDOW_MIN ? 'promo_credit' : 'none'
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  })
}

async function svcFetch(path: string, init: RequestInit = {}) {
  return fetch(`${SUPABASE_URL}${path}`, {
    ...init,
    headers: {
      'Authorization': `Bearer ${SERVICE_ROLE_KEY}`,
      'apikey':        SERVICE_ROLE_KEY,
      'Content-Type':  'application/json',
      ...(init.headers ?? {}),
    },
  })
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS })
  if (req.method !== 'POST')    return json({ error: 'Method not allowed' }, 405)

  // ── Auth ─────────────────────────────────────────────────────────────────
  const authHeader = req.headers.get('Authorization')
  if (!authHeader?.startsWith('Bearer '))
    return json({ error: 'Unauthorized' }, 401)
  const accessToken = authHeader.slice(7)

  // Use ANON_KEY here — the user's JWT is verified by Supabase's own auth service,
  // which accepts the anon key. Sending SERVICE_ROLE_KEY here would expose it in a
  // user-facing code path and grant unnecessary privilege.
  const userRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { 'Authorization': `Bearer ${accessToken}`, 'apikey': SUPABASE_ANON_KEY },
  })
  if (!userRes.ok) return json({ error: 'Invalid or expired token' }, 401)
  const { id: userId } = await userRes.json()
  if (!userId) return json({ error: 'Could not identify user' }, 400)

  // ── Input ─────────────────────────────────────────────────────────────────
  let body: { bookingId?: string } = {}
  try { body = await req.json() } catch { /* ignore */ }
  const bookingId = body.bookingId
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  if (!bookingId || typeof bookingId !== 'string' || !UUID_RE.test(bookingId))
    return json({ error: 'bookingId must be a valid UUID' }, 400)

  // ── Load booking ──────────────────────────────────────────────────────────
  const lookupRes = await svcFetch(
    `/rest/v1/bookings?id=eq.${encodeURIComponent(bookingId)}&select=*`,
  )
  if (!lookupRes.ok)
    return json({ error: 'Could not look up booking' }, 500)

  const rows = await lookupRes.json() as Array<{
    id: string; user_id: string; status: string; payment_status: string
    payment_method: string
    booking_date: string; booking_time: string; price: number
    barber_id: string | null
  }>
  const booking = rows[0]
  if (!booking)                     return json({ error: 'Booking not found' }, 404)
  if (booking.user_id !== userId)   return json({ error: 'Forbidden' }, 403)
  if (booking.status === 'cancelled') return json({ ok: true, alreadyCancelled: true })

  // Paid bookings require a support-assisted refund — self-service cancel would
  // issue a promo credit without first reversing the card charge.
  if (booking.payment_status === 'paid')
    return json({ error: 'Paid bookings cannot be self-cancelled. Please contact support.' }, 400)

  // A captured payment that could not secure the slot is already in a manual
  // refund path. A second self-service cancellation must not mint a promo code.
  if (booking.payment_status === 'refund_required')
    return json({ error: 'This booking is already awaiting manual refund resolution.' }, 400)

  // ── Rate limit: max 3 CANCEL-* codes issued per user in the last 60 min ──
  // Prevents users from generating unlimited promo credits by rapid cancelling.
  const sixtyMinsAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString()
  const rateRes = await svcFetch(
    `/rest/v1/promo_codes?user_id=eq.${encodeURIComponent(userId)}&code=like.CANCEL-*` +
    `&created_at=gte.${encodeURIComponent(sixtyMinsAgo)}&select=id`,
  )
  if (rateRes.ok) {
    const recentCodes = await rateRes.json() as Array<{ id: string }>
    if (recentCodes.length >= 3)
      return json({ error: 'Too many cancellations. Please try again in an hour.' }, 429)
  }

  // ── Compute policy ────────────────────────────────────────────────────────
  // Append the shop timezone offset so Date() interprets the wall-clock time
  // correctly. Without this, Deno (UTC) would parse 10:00 as 10:00 UTC instead
  // of 10:00 EET (UTC+2), making cancellations ~2 h too late.
  const reservationTime = new Date(`${booking.booking_date}T${booking.booking_time}${SHOP_TIMEZONE_OFFSET}`)
  if (Number.isNaN(reservationTime.getTime()))
    return json({ error: 'Booking has an invalid date/time' }, 400)

  const refundType = policyFor(reservationTime)
  const effectiveRefundType: RefundType =
    booking.payment_method === 'card' && booking.payment_status === 'pending'
      ? 'none'
      : refundType

  // ── Issue credit code if within window ───────────────────────────────────
  let creditCode: string | null = null

  if (effectiveRefundType === 'promo_credit') {
    // Deposit = 10% of service price, minimum 100 EGP
    const creditValue = Math.max(100, Math.round(booking.price * 0.1))
    const codeRaw = crypto.randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()
    creditCode = `CANCEL-${codeRaw}`

    const insRes = await svcFetch('/rest/v1/promo_codes', {
      method: 'POST',
      headers: { 'Prefer': 'return=representation' },
      body: JSON.stringify({
        code:            creditCode,
        user_id:         userId,
        discount_value:  creditValue,
        discount_type:   'fixed',
        status:          'active',
        expires_at:      new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
        reward_title:    'Cancellation Credit',
        reward_points:   0,
      }),
    })
    if (!insRes.ok) {
      console.error(JSON.stringify({ fn: 'cancel-booking', error: 'credit code insert failed', context: { userId, bookingId, status: insRes.status, body: await insRes.text() } }))
      creditCode = null  // non-fatal — still cancel the booking
    }
  }

  // ── Mark booking cancelled ────────────────────────────────────────────────
  const updRes = await svcFetch(
    `/rest/v1/bookings?id=eq.${encodeURIComponent(booking.id)}`,
    { method: 'PATCH', body: JSON.stringify({ status: 'cancelled' }) },
  )
  if (!updRes.ok) {
    console.error(JSON.stringify({ fn: 'cancel-booking', error: 'booking update failed', context: { userId, bookingId, status: updRes.status, body: await updRes.text() } }))
    return json({ error: 'Could not cancel booking' }, 500)
  }

  // ── Release barber slot (best-effort) ─────────────────────────────────────
  if (booking.barber_id) {
    await svcFetch(
      `/rest/v1/barber_availability` +
        `?barber_id=eq.${booking.barber_id}` +
        `&date_key=eq.${booking.booking_date}` +
        `&slot=eq.${encodeURIComponent(booking.booking_time)}`,
      { method: 'PATCH', body: JSON.stringify({ is_booked: false, booking_id: null }) },
    ).catch(err => console.error(JSON.stringify({ fn: 'cancel-booking', error: 'slot release failed', context: { barberId: booking.barber_id, err: String(err) } })))
  }

  return json({ ok: true, refundType: effectiveRefundType, creditCode })
})
