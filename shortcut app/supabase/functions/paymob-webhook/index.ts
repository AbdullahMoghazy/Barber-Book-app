import { serve } from 'https://deno.land/std@0.224.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'

const PAYMOB_API_URL = 'https://accept.paymob.com/api'

// Issues a full refund for a captured Paymob transaction.
// Returns the new refund transaction ID on success.
async function refundPaymobTransaction(
  apiKey: string,
  transactionId: number,
  amountCents: number,
): Promise<{ ok: boolean; refundId?: number; error?: string }> {
  try {
    const authRes = await fetch(`${PAYMOB_API_URL}/auth/tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: apiKey }),
    })
    const { token } = await authRes.json() as { token?: string }
    if (!token) return { ok: false, error: 'Paymob auth failed during refund' }

    const refundRes = await fetch(`${PAYMOB_API_URL}/acceptance/void_refund/refund`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ auth_token: token, transaction_id: transactionId, amount_cents: amountCents }),
    })
    const refundData = await refundRes.json() as { id?: number; success?: boolean; message?: string }
    if (refundData.id && refundData.success) return { ok: true, refundId: refundData.id }
    return { ok: false, error: refundData.message ?? JSON.stringify(refundData) }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

// ─── HMAC field order ─────────────────────────────────────────────────────────
// Source: Paymob official documentation (requires portal login):
//   https://developers.paymob.com/paymob-docs/developers/webhook-callbacks-and-hmac
//
// Algorithm : HMAC-SHA512
// Input     : values of the 20 fields below, read from body.obj, concatenated
//             in this exact alphabetical order with NO separator between them.
//             Booleans → lowercase 'true' / 'false' (JavaScript String() behaviour).
//             Null / undefined fields → empty string '' (assumption: field absent
//             in non-card payments; verify against Paymob if you add wallet methods).
// Output    : hex-encoded digest, compared against the `?hmac=` query parameter.
const HMAC_FIELDS = [
  'amount_cents',
  'created_at',
  'currency',
  'error_occured',           // sic — Paymob's documented spelling
  'has_parent_transaction',
  'id',
  'integration_id',
  'is_3d_secure',
  'is_auth',
  'is_capture',
  'is_refunded',
  'is_standalone_payment',
  'is_voided',
  'order.id',
  'owner',
  'pending',
  'source_data.pan',
  'source_data.sub_type',
  'source_data.type',
  'success',
] as const

function getNestedValue(obj: Record<string, unknown>, path: string): unknown {
  return path.split('.').reduce(
    (o: unknown, key: string) =>
      o != null && typeof o === 'object' ? (o as Record<string, unknown>)[key] : undefined,
    obj,
  )
}

function buildHmacString(obj: Record<string, unknown>): string {
  return HMAC_FIELDS.map(field => {
    const value = getNestedValue(obj, field)
    if (value === null || value === undefined) return ''
    return String(value)
  }).join('')
}

// Constant-time comparison prevents timing side-channel attacks
function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return diff === 0
}

async function verifyHmac(
  obj: Record<string, unknown>,
  receivedHmac: string,
  secret: string,
): Promise<boolean> {
  const message = buildHmacString(obj)
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-512' },
    false,
    ['sign'],
  )
  const signatureBytes = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message))
  const computedHmac = Array.from(new Uint8Array(signatureBytes))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('')
  return constantTimeEqual(computedHmac, receivedHmac.toLowerCase())
}

async function reportToSentry(dsn: string | undefined, message: string, extra: Record<string, unknown>): Promise<void> {
  if (!dsn) return
  try {
    const url = new URL(dsn)
    const projectId = url.pathname.replace('/', '')
    const sentryUrl = `${url.protocol}//${url.host}/api/${projectId}/store/`
    const publicKey = url.username
    await fetch(sentryUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${publicKey}`,
      },
      body: JSON.stringify({
        message,
        level: 'error',
        extra,
        platform: 'javascript',
        timestamp: new Date().toISOString(),
      }),
    })
  } catch { /* non-fatal — alerting must never block webhook response */ }
}

interface BookingRow {
  id: string
  payment_status: string
  paymob_transaction_id: number | null
  barber_id: string | null
  booking_date: string | null
  booking_time: string | null
  applied_promo_code: string | null
}

serve(async (req) => {
  // Server-to-server only — no CORS headers intentionally.
  // Paymob calls this from their backend; there is no browser origin.
  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 })
  }

  const serviceClient = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  )

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return new Response('Bad request: invalid JSON', { status: 400 })
  }

  const obj = (body.obj ?? body) as Record<string, unknown>
  const receivedHmac = new URL(req.url).searchParams.get('hmac') ?? ''

  async function logEvent(bookingId: string | null, hmacValid: boolean): Promise<void> {
    const { error } = await serviceClient.from('payment_events').insert({
      booking_id:            bookingId,
      paymob_order_id:       (obj?.order as Record<string, unknown>)?.id ?? null,
      paymob_transaction_id: obj?.id ?? null,
      raw_payload:           body,
      hmac_valid:            hmacValid,
    })
    if (error) console.error('[paymob-webhook] failed to log payment_event', error)
  }

  // ── 1. Verify HMAC ──────────────────────────────────────────────────────────
  const hmacValid = receivedHmac.length > 0
    && await verifyHmac(obj, receivedHmac, Deno.env.get('PAYMOB_HMAC_SECRET')!)

  if (!hmacValid) {
    // Return 200 to stop Paymob retry storms — a retry cannot fix HMAC mismatch.
    console.error('[paymob-webhook] HMAC mismatch — possible tampered payload or misconfigured secret', {
      receivedPrefix: receivedHmac.slice(0, 8) + '…',
    })
    await reportToSentry(
      Deno.env.get('SENTRY_DSN'),
      '[paymob-webhook] HMAC mismatch — possible tampered payload or misconfigured secret',
      { receivedPrefix: receivedHmac.slice(0, 8) + '…' }
    )
    await logEvent(null, false)
    return new Response('ok', { status: 200 })
  }

  const paymobOrderId       = ((obj?.order as Record<string, unknown>)?.id ?? null) as number | null
  const paymobTransactionId = (obj?.id ?? null) as number | null
  const isSuccess           = obj?.success === true

  // ── 2. Look up the booking ──────────────────────────────────────────────────
  if (paymobOrderId === null) {
    console.warn('[paymob-webhook] payload has no order.id — cannot correlate to booking')
    await logEvent(null, true)
    return new Response('ok', { status: 200 })
  }

  const { data: rows, error: lookupError } = await serviceClient
    .from('bookings')
    .select('id, payment_status, paymob_transaction_id, barber_id, booking_date, booking_time, applied_promo_code')
    .eq('paymob_order_id', paymobOrderId)
    .limit(1)

  if (lookupError || !rows || rows.length === 0) {
    console.warn('[paymob-webhook] no booking found for paymob_order_id', paymobOrderId)
    await logEvent(null, true)
    return new Response('ok', { status: 200 })
  }

  const booking = rows[0] as BookingRow

  // ── 3. Idempotency ──────────────────────────────────────────────────────────
  // Paymob may re-deliver the same webhook. If this exact transaction already
  // transitioned the booking to 'paid', acknowledge without writing again.
  if (
    booking.payment_status === 'paid' &&
    booking.paymob_transaction_id === paymobTransactionId
  ) {
    await logEvent(booking.id, true)
    return new Response('ok', { status: 200 })
  }

  // ── 4. Update payment state ─────────────────────────────────────────────────
  if (isSuccess) {
    const { data: finalizeResult, error: finalizeError } = await serviceClient.rpc(
      'finalize_card_booking_payment',
      {
        p_booking_id: booking.id,
        p_paymob_transaction_id: paymobTransactionId,
      },
    )

    if (finalizeError) {
      console.error('[paymob-webhook] failed to finalize paid booking', {
        bookingId: booking.id,
        finalizeError,
      })
      return new Response('Internal error', { status: 500 })
    }

    const result = (finalizeResult ?? {}) as {
      ok?: boolean
      status?: string
      error?: string
      already_processed?: boolean
    }

    if (result.status === 'refund_required') {
      // Slot was unavailable after payment was captured — attempt an automatic refund.
      const paymobApiKey = Deno.env.get('PAYMOB_API_KEY')
      const chargedCents = Number(obj?.amount_cents ?? 0)

      if (paymobApiKey && paymobTransactionId !== null && chargedCents > 0) {
        const refundResult = await refundPaymobTransaction(paymobApiKey, paymobTransactionId, chargedCents)
        if (refundResult.ok) {
          // Mark booking as refunded so the user sees the correct state.
          await serviceClient
            .from('bookings')
            .update({ payment_status: 'refunded' })
            .eq('id', booking.id)
          console.info('[paymob-webhook] automatic refund issued', {
            bookingId: booking.id,
            refundTransactionId: refundResult.refundId,
            amountCents: chargedCents,
          })
          await logEvent(booking.id, true)
          return new Response('ok', { status: 200 })
        }
        // Refund API call failed — fall through to Sentry alert for manual resolution.
        console.error('[paymob-webhook] automatic refund failed', {
          bookingId: booking.id,
          paymobTransactionId,
          refundError: refundResult.error,
        })
        await reportToSentry(
          Deno.env.get('SENTRY_DSN'),
          '[paymob-webhook] automatic refund failed — manual action required',
          { bookingId: booking.id, paymobTransactionId, amountCents: chargedCents, refundError: refundResult.error },
        )
      } else {
        // Missing env var or zero amount — cannot attempt refund.
        console.error('[paymob-webhook] cannot auto-refund: missing PAYMOB_API_KEY or zero amount', {
          bookingId: booking.id,
          paymobTransactionId,
          chargedCents,
          hasApiKey: !!paymobApiKey,
        })
        await reportToSentry(
          Deno.env.get('SENTRY_DSN'),
          '[paymob-webhook] payment captured but booking needs manual resolution (missing config)',
          { bookingId: booking.id, paymobTransactionId, reason: result.error },
        )
      }
      await logEvent(booking.id, true)
      return new Response('ok', { status: 200 })
    }

    if (!result.ok || result.status !== 'paid') {
      console.error('[paymob-webhook] unexpected finalize result', {
        bookingId: booking.id,
        paymobTransactionId,
        result,
      })
      return new Response('Internal error', { status: 500 })
    }

    console.info('[paymob-webhook] booking marked paid', {
      bookingId: booking.id,
      paymobTransactionId,
      alreadyProcessed: !!result.already_processed,
    })
  } else {
    // Payment declined or failed on the card network.
    // State-machine guard: only downgrade from 'pending' → 'failed'.
    // If 'paid' or 'refunded' is already set, a late-arriving failure webhook
    // (e.g. out-of-order retries) must NOT overwrite the real outcome.
    await serviceClient
      .from('bookings')
      .update({ payment_status: 'failed' })
      .eq('id', booking.id)
      .eq('payment_status', 'pending')

    console.info('[paymob-webhook] booking marked failed', {
      bookingId: booking.id, paymobTransactionId,
    })
  }

  await logEvent(booking.id, true)
  return new Response('ok', { status: 200 })
})
