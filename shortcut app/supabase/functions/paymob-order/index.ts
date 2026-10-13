import { serve } from 'https://deno.land/std@0.224.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'

const PAYMOB_API_URL = 'https://accept.paymob.com/api'

// Fail fast at startup if ALLOWED_ORIGIN is missing — a wildcard fallback would
// let any website trigger Paymob orders on behalf of a logged-in user.
const ALLOWED_ORIGIN = Deno.env.get('ALLOWED_ORIGIN')
if (!ALLOWED_ORIGIN) throw new Error('[paymob-order] ALLOWED_ORIGIN env var is required')

const corsHeaders = {
  'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

interface BookingRow {
  id: string
  user_id: string
  price: number
  payment_status: string
  shop_name: string | null
  service_label: string | null
}

interface UserStatsRow {
  free_fees: number
}

interface PromoRow {
  id: string
  user_id: string | null
  discount_value: number
  discount_type: 'percentage' | 'fixed'
  status: string
  expires_at: string | null
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: corsHeaders })
    }

    // Verify the caller is an authenticated Shortcut user via their JWT
    const anonClient = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: authHeader } } },
    )
    const { data: { user }, error: authError } = await anonClient.auth.getUser()
    if (authError || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: corsHeaders })
    }

    // Service-role client bypasses RLS — used only for reads the user cannot do
    // (e.g. user_stats lookup, promo ownership) and for writes that need system-level trust.
    const serviceClient = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    )

    // ── Rate limit: max 3 pending bookings created in the last 60 seconds ───────
    // Prevents automated scripts from hammering Paymob order creation.
    const rateLimitCutoff = new Date(Date.now() - 60 * 1000).toISOString()
    const { data: recentAttempts } = await serviceClient
      .from('bookings')
      .select('id')
      .eq('user_id', user.id)
      .eq('payment_status', 'pending')
      .gte('created_at', rateLimitCutoff)

    if (recentAttempts && recentAttempts.length >= 3) {
      return new Response(
        JSON.stringify({ error: 'Too many payment attempts. Please wait a moment.' }),
        { status: 429, headers: corsHeaders },
      )
    }

    // Client must only send bookingId. Amount is NEVER trusted from the client.
    const body = await req.json()
    const { bookingId, promoCode, billingName, billingEmail } = body as {
      bookingId: string
      promoCode?: string
      billingName?: string
      billingEmail?: string
    }

    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    if (!bookingId || typeof bookingId !== 'string' || !UUID_RE.test(bookingId)) {
      return new Response(JSON.stringify({ error: 'bookingId must be a valid UUID' }), { status: 400, headers: corsHeaders })
    }

    const safeBillingName = typeof billingName === 'string'
      ? billingName.trim().slice(0, 100).replace(/[^a-zA-Z؀-ۿ\s'-]/g, '')
      : undefined
    const safeBillingEmail = typeof billingEmail === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(billingEmail.trim())
      ? billingEmail.trim().slice(0, 254)
      : undefined

    // ── 1. Fetch booking and verify ownership ────────────────────────────────
    const { data: bookingRows, error: bookingError } = await serviceClient
      .from('bookings')
      .select('id, user_id, price, payment_status, shop_name, service_label')
      .eq('id', bookingId)
      .limit(1)

    if (bookingError || !bookingRows || bookingRows.length === 0) {
      console.error('[paymob-order] booking not found', { bookingId, bookingError })
      return new Response(JSON.stringify({ error: 'Booking not found' }), { status: 404, headers: corsHeaders })
    }

    const booking = bookingRows[0] as BookingRow

    // Reject if the booking does not belong to the requesting user
    if (booking.user_id !== user.id) {
      console.error('[paymob-order] ownership mismatch', { bookingId, bookingUserId: booking.user_id, requestUserId: user.id })
      return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 403, headers: corsHeaders })
    }

    // Reject if booking is not in the expected pending state
    if (booking.payment_status !== 'pending') {
      return new Response(
        JSON.stringify({ error: `Booking payment_status is '${booking.payment_status}', expected 'pending'` }),
        { status: 400, headers: corsHeaders },
      )
    }

    // ── 2. Server-side amount calculation (NEVER trust client amount) ────────
    const { data: statsRows } = await serviceClient
      .from('user_stats')
      .select('free_fees')
      .eq('user_id', user.id)
      .limit(1)

    const freeFees = (statsRows as UserStatsRow[] | null)?.[0]?.free_fees ?? 0
    const servicePrice = booking.price ?? 0

    // If the user still has free booking passes, the booking fee is waived.
    // Free bookings must go through the free-booking code path on the client —
    // they should never reach this edge function.
    if (freeFees > 0) {
      console.warn('[paymob-order] user has free_fees but reached paid flow', { userId: user.id, freeFees })
      return new Response(
        JSON.stringify({ error: 'No payment required. Use the free booking flow.' }),
        { status: 400, headers: corsHeaders },
      )
    }

    // 10% booking fee, calculated server-side
    const bookingFee = Math.round(servicePrice * 0.1)

    // ── 3. Apply promo code discount (server-validated) ──────────────────────
    let promoDiscount = 0
    // validatedPromoCode is null unless a valid, owned code is confirmed server-side.
    let validatedPromoCode: string | null = null
    const cleanPromoCode = promoCode?.trim().toUpperCase() ?? null

    if (cleanPromoCode) {
      const { data: promoRows } = await serviceClient
        .from('promo_codes')
        .select('id, user_id, discount_value, discount_type, status, expires_at')
        .eq('code', cleanPromoCode)
        .eq('status', 'active')
        .limit(1)

      const promo = (promoRows as PromoRow[] | null)?.[0] ?? null

      if (promo && (!promo.expires_at || new Date(promo.expires_at) > new Date())) {
        // If the code is user-scoped, verify ownership (marketing codes have null user_id)
        const ownershipOk = !promo.user_id || promo.user_id === user.id
        if (ownershipOk) {
          promoDiscount = promo.discount_type === 'percentage'
            ? Math.round(bookingFee * promo.discount_value / 100)
            : Math.min(promo.discount_value, bookingFee)
          validatedPromoCode = cleanPromoCode
        } else {
          console.warn('[paymob-order] promo code user mismatch (not applied)', {
            codeUser: promo.user_id, requestUser: user.id,
          })
        }
      }
    }

    // Always overwrite applied_promo_code — even with null — so that if the user
    // retries with a different (or no) code, the stale value from a prior attempt
    // is replaced rather than silently kept and redeemed on the next success.
    await serviceClient
      .from('bookings')
      .update({ applied_promo_code: validatedPromoCode })
      .eq('id', bookingId)

    const amountCents = Math.max(0, bookingFee - promoDiscount) * 100

    if (amountCents < 100) {
      // After discount, nothing to charge — should not happen for paid flow
      return new Response(
        JSON.stringify({ error: 'No payment required after discount' }),
        { status: 400, headers: corsHeaders },
      )
    }

    // ── 4. Paymob: authenticate ──────────────────────────────────────────────
    const API_KEY        = Deno.env.get('PAYMOB_API_KEY')!
    const INTEGRATION_ID = Number(Deno.env.get('PAYMOB_INTEGRATION_ID')!)
    const APPLE_PAY_ID   = Deno.env.get('PAYMOB_APPLE_PAY_INTEGRATION_ID')
      ? Number(Deno.env.get('PAYMOB_APPLE_PAY_INTEGRATION_ID'))
      : null
    const IFRAME_ID      = Deno.env.get('PAYMOB_IFRAME_ID')!

    const authRes = await fetch(`${PAYMOB_API_URL}/auth/tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: API_KEY }),
    })
    const { token: paymobToken } = await authRes.json()
    if (!paymobToken) throw new Error('Paymob auth failed')

    // ── 5. Paymob: create order ──────────────────────────────────────────────
    // Use shop_name and service_label from DB — not from client
    const shopName    = booking.shop_name    ?? 'Shortcut'
    const serviceLabel = booking.service_label ?? 'Barber Service'

    const orderRes = await fetch(`${PAYMOB_API_URL}/ecommerce/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        auth_token: paymobToken,
        delivery_needed: false,
        amount_cents: amountCents,
        currency: 'EGP',
        merchant_order_id: bookingId,
        items: [{ name: serviceLabel, amount_cents: amountCents, description: shopName, quantity: 1 }],
      }),
    })
    const { id: orderId } = await orderRes.json()
    if (!orderId) throw new Error('Paymob order creation failed')

    // Write paymob_order_id to the booking row before issuing the payment key.
    // If this fails we abort — an unlinked Paymob order would create an orphan.
    const { data: updatedRows, error: updateError } = await serviceClient
      .from('bookings')
      .update({ paymob_order_id: orderId })
      .eq('id', bookingId)
      .select('id')

    if (updateError || !updatedRows || updatedRows.length === 0) {
      console.error('[paymob-order] failed to write paymob_order_id', { bookingId, orderId, updateError })
      return new Response(
        JSON.stringify({ error: 'Could not link Paymob order to booking. Payment aborted.' }),
        { status: 500, headers: corsHeaders },
      )
    }

    // ── 6. Paymob: request payment key ──────────────────────────────────────
    // Fetch the user's phone number from profiles if stored — Paymob's fraud
    // rules flag obviously fake phone numbers like '+20000000000'.
    let billingPhone = '+20000000000'  // safe fallback
    try {
      const { data: profileRows } = await serviceClient
        .from('profiles')
        .select('phone')
        .eq('id', user.id)
        .limit(1)
      const profilePhone = (profileRows as any[])?.[0]?.phone
      if (profilePhone && typeof profilePhone === 'string' && profilePhone.startsWith('+')) {
        billingPhone = profilePhone
      }
    } catch { /* non-fatal; proceed with fallback */ }

    const billing = {
      apartment: 'N/A', email: safeBillingEmail ?? user.email ?? '',
      floor: 'N/A', first_name: ((safeBillingName ?? 'Customer').split(' ')[0] || 'Customer'),
      street: 'N/A', building: 'N/A', phone_number: billingPhone,
      shipping_method: 'PKG', postal_code: 'N/A', city: 'Cairo',
      country: 'EG', last_name: (safeBillingName ?? 'Customer').split(' ').slice(1).join(' ') || 'Customer',
      state: 'Cairo',
    }

    const keyRes = await fetch(`${PAYMOB_API_URL}/acceptance/payment_keys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        auth_token: paymobToken,
        amount_cents: amountCents,
        expiration: 3600,
        order_id: orderId,
        billing_data: billing,
        currency: 'EGP',
        integration_id: INTEGRATION_ID,
        lock_order_when_paid: true,
      }),
    })
    const { token: paymentToken } = await keyRes.json()
    if (!paymentToken) throw new Error('Paymob payment key request failed')

    let applePayToken: string | null = null
    if (APPLE_PAY_ID) {
      const apRes = await fetch(`${PAYMOB_API_URL}/acceptance/payment_keys`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          auth_token: paymobToken,
          amount_cents: amountCents,
          expiration: 3600,
          order_id: orderId,
          billing_data: billing,
          currency: 'EGP',
          integration_id: APPLE_PAY_ID,
          lock_order_when_paid: true,
        }),
      })
      const apData = await apRes.json()
      applePayToken = apData.token ?? null
    }

    console.info('[paymob-order] order created', {
      bookingId, orderId,
      amountCents,
      promoApplied: !!cleanPromoCode && promoDiscount > 0,
    })

    return new Response(
      JSON.stringify({
        iframeUrl: `https://accept.paymob.com/api/acceptance/iframes/${IFRAME_ID}?payment_token=${paymentToken}`,
        paymentToken,
        applePayToken,
        orderId,
        // Return the server-calculated amount so the client can display it accurately
        amountCents,
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    )
  } catch (err) {
    console.error(JSON.stringify({ fn: 'paymob-order', error: err instanceof Error ? err.message : String(err) }))
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Internal error' }),
      { status: 500, headers: corsHeaders },
    )
  }
})
