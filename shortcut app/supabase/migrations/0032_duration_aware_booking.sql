-- Migration 0032 — Duration-aware booking: enforce full service duration in slot calendar
--
-- Problem: A 60-minute service booked at 14:00 only blocked the 14:00 slot.
--          The 14:30 slot remained free, allowing overlapping appointments.
--
-- Fix:
--   1. Add duration_min column to bookings.
--   2. Backfill existing bookings from service_ids.
--   3. create_cash_booking_with_benefits: block ALL 30-min slots the service covers.
--   4. finalize_card_booking_payment: same multi-slot blocking.
--   5. release_barber_slot_for_booking: unchanged — already releases all via booking_id.
--   6. Backfill barber_availability for future bookings that missed adjacent slots.
--   7. get_slots_for_date: unchanged — barber_availability is now the complete source.
--
-- Race-condition safety: ON CONFLICT DO UPDATE WHERE is_booked=false.
--   If any covered slot is already booked, the WHERE condition fails and that slot's
--   row-count contribution is 0. Checking v_rows < v_expected_slots detects any
--   conflict atomically within the same statement.

-- ─── 1. Add duration_min to bookings ─────────────────────────────────────────
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS duration_min int NOT NULL DEFAULT 30;

-- ─── 2. Backfill duration_min from stored service_ids ────────────────────────
-- Only updates rows that still have the default (30) and have service_ids.
-- Uses the canonical service durations from data/services.ts.
WITH service_durations(svc_id, dur_min) AS (
  VALUES
    ('haircut',        40),
    ('beard-trim',     25),
    ('lineup',         20),
    ('face-cleansing', 30),
    ('hair-treatment', 45),
    ('blowout',        45),
    ('hair-cut-female',60),
    ('hair-color',     90),
    ('manicure',       45),
    ('gel-nails',      60),
    ('pedicure',       50),
    ('full-makeup',    60),
    ('facial',         60),
    ('massage',        60),
    ('keratin',        120)
)
UPDATE bookings b
SET duration_min = sub.total_dur
FROM (
  SELECT b2.id,
         GREATEST(30, COALESCE(SUM(sd.dur_min), 30)) AS total_dur
  FROM bookings b2
  CROSS JOIN LATERAL unnest(string_to_array(b2.service_ids, ',')) AS svc(id)
  JOIN service_durations sd ON sd.svc_id = svc.id
  WHERE b2.duration_min = 30
    AND b2.service_ids IS NOT NULL
    AND b2.service_ids <> ''
  GROUP BY b2.id
) sub
WHERE b.id = sub.id;

-- ─── 3. Backfill barber_availability for future bookings ─────────────────────
-- Adds the previously-missing adjacent 30-min slots for bookings whose
-- duration_min > 30 but only had their start slot stored in barber_availability.
INSERT INTO barber_availability (barber_id, date_key, slot, is_booked, booking_id)
SELECT
  b.barber_id,
  b.booking_date,
  (b.booking_time + (n.n * interval '30 minutes'))::time,
  true,
  b.id
FROM bookings b
CROSS JOIN LATERAL generate_series(
  1,
  GREATEST(0, ceil(b.duration_min::numeric / 30)::int - 1)
) AS n(n)
WHERE b.status = 'confirmed'
  AND b.payment_status IN ('pending', 'paid')
  AND b.booking_date >= CURRENT_DATE
  AND b.barber_id IS NOT NULL
  AND b.duration_min > 30
ON CONFLICT (barber_id, date_key, slot) DO NOTHING;

-- ─── 4. Index to help interval overlap reads from the booking screen ─────────
CREATE INDEX IF NOT EXISTS idx_bookings_barber_date_avail
  ON bookings (barber_id, booking_date, booking_time, duration_min)
  WHERE status = 'confirmed' AND payment_status IN ('pending', 'paid');

-- ─── 5. Rewrite create_cash_booking_with_benefits ────────────────────────────
-- Added parameter: p_duration_min (defaults to 30 for backward compatibility).
-- Changed: claims all ceil(p_duration_min / 30) consecutive 30-min slots.
CREATE OR REPLACE FUNCTION create_cash_booking_with_benefits(
  p_shop_id       uuid,
  p_barber_id     uuid,
  p_date_key      date,
  p_slot          time,
  p_shop_name     text,
  p_barber_name   text,
  p_service_label text    DEFAULT null,
  p_service_ids   text    DEFAULT null,
  p_price         int     DEFAULT 0,
  p_customer_name text    DEFAULT null,
  p_promo_code    text    DEFAULT null,
  p_use_free_fee  boolean DEFAULT false,
  p_duration_min  int     DEFAULT 30
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_booking_id      uuid    := gen_random_uuid();
  v_rows            int;
  v_expected_slots  int;
  v_promo           promo_codes%rowtype;
  v_promo_code      text    := nullif(upper(trim(coalesce(p_promo_code, ''))), '');
  v_free_fees       int;
  v_remaining_free_fees int := null;
  v_created_at      timestamptz;
  v_duration_min    int     := GREATEST(30, coalesce(p_duration_min, 30));
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN json_build_object('ok', false, 'error', 'Authentication required');
  END IF;

  IF p_use_free_fee AND v_promo_code IS NOT NULL THEN
    RETURN json_build_object('ok', false, 'error',
      'Choose either a free booking credit or a promo code, not both.');
  END IF;

  IF p_use_free_fee THEN
    SELECT free_fees INTO v_free_fees
      FROM user_stats
     WHERE user_id = auth.uid()
       FOR UPDATE;

    IF coalesce(v_free_fees, 0) <= 0 THEN
      RETURN json_build_object('ok', false, 'error',
        'Your free booking credit is no longer available.');
    END IF;
  END IF;

  IF v_promo_code IS NOT NULL THEN
    SELECT * INTO v_promo FROM promo_codes WHERE code = v_promo_code FOR UPDATE;

    IF NOT FOUND THEN
      RETURN json_build_object('ok', false, 'error', 'Promo code not found.');
    END IF;
    IF v_promo.status <> 'active' THEN
      RETURN json_build_object('ok', false, 'error',
        'This promo code has already been used or expired.');
    END IF;
    IF v_promo.expires_at IS NOT NULL AND v_promo.expires_at < now() THEN
      UPDATE promo_codes SET status = 'expired' WHERE id = v_promo.id;
      RETURN json_build_object('ok', false, 'error', 'This promo code has expired.');
    END IF;
    IF v_promo.user_id IS NOT NULL AND v_promo.user_id <> auth.uid() THEN
      RETURN json_build_object('ok', false, 'error',
        'This promo code is not assigned to your account.');
    END IF;
  END IF;

  -- Number of 30-min slots this service occupies.
  -- e.g. 40 min → 2 slots (40:00-41:30 spans the 30-min boundary at HH:30).
  v_expected_slots := GREATEST(1, ceil(v_duration_min::numeric / 30)::int);

  -- Atomically claim all covered slots.
  -- ON CONFLICT DO UPDATE WHERE is_booked=false:
  --   • if the slot is free   → row is inserted or updated  → counts toward v_rows
  --   • if the slot is taken  → WHERE fails, no update      → contributes 0 to v_rows
  -- After the statement: v_rows < v_expected_slots ↔ at least one slot was already booked.
  INSERT INTO barber_availability (barber_id, date_key, slot, is_booked, booking_id)
  SELECT p_barber_id,
         p_date_key,
         p_slot + (n * interval '30 minutes'),
         true,
         v_booking_id
  FROM generate_series(0, v_expected_slots - 1) AS n
  ON CONFLICT (barber_id, date_key, slot) DO UPDATE
    SET is_booked  = true,
        booking_id = excluded.booking_id
    WHERE barber_availability.is_booked = false;

  GET DIAGNOSTICS v_rows = row_count;
  IF v_rows < v_expected_slots THEN
    RETURN json_build_object('ok', false, 'error', 'slot_taken');
  END IF;

  IF p_use_free_fee THEN
    UPDATE user_stats
       SET free_fees   = free_fees - 1,
           updated_at  = now()
     WHERE user_id = auth.uid()
    RETURNING free_fees INTO v_remaining_free_fees;
  END IF;

  IF v_promo_code IS NOT NULL THEN
    UPDATE promo_codes SET status = 'used' WHERE id = v_promo.id;
  END IF;

  INSERT INTO bookings (
    id, user_id, shop_id, barber_id,
    shop_name, barber_name,
    service_id, service_ids, service_label, customer_name,
    booking_date, booking_time, price, duration_min,
    status, payment_method, payment_status, applied_promo_code
  ) VALUES (
    v_booking_id, auth.uid(), p_shop_id, p_barber_id,
    p_shop_name, p_barber_name,
    null, nullif(p_service_ids, ''), p_service_label,
    nullif(trim(coalesce(p_customer_name, '')), ''),
    p_date_key, p_slot, p_price, v_duration_min,
    'confirmed', 'cash', 'pending', v_promo_code
  )
  RETURNING created_at INTO v_created_at;

  RETURN json_build_object(
    'ok',   true,
    'free_fees_remaining', v_remaining_free_fees,
    'booking', json_build_object(
      'id',            v_booking_id,
      'shop_id',       p_shop_id,
      'barber_id',     p_barber_id,
      'service_id',    null,
      'service_ids',   nullif(p_service_ids, ''),
      'service_label', p_service_label,
      'shop_name',     p_shop_name,
      'barber_name',   p_barber_name,
      'booking_date',  p_date_key,
      'booking_time',  to_char(p_slot, 'HH24:MI:SS'),
      'price',         p_price,
      'duration_min',  v_duration_min,
      'created_at',    v_created_at,
      'status',        'confirmed',
      'payment_status','pending'
    )
  );
END;
$$;

-- Re-grant with new signature (old 12-arg version is superseded by 13-arg version)
GRANT EXECUTE ON FUNCTION create_cash_booking_with_benefits(
  uuid, uuid, date, time, text, text, text, text, int, text, text, boolean, int
) TO authenticated;

-- ─── 6. Rewrite finalize_card_booking_payment ────────────────────────────────
-- Same multi-slot blocking logic: claims all consecutive 30-min slots.
-- If any slot is already taken → payment captured but slot unavailable →
-- mark as refund_required (existing behaviour, now for multi-slot).
CREATE OR REPLACE FUNCTION finalize_card_booking_payment(
  p_booking_id             uuid,
  p_paymob_transaction_id  bigint
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_booking        bookings%rowtype;
  v_slot_rows      int := 0;
  v_expected_slots int;
BEGIN
  SELECT * INTO v_booking FROM bookings WHERE id = p_booking_id FOR UPDATE;

  IF NOT FOUND THEN
    RETURN json_build_object('ok', false, 'error', 'booking_not_found');
  END IF;

  IF v_booking.payment_status = 'paid' THEN
    RETURN json_build_object('ok', true, 'status', 'paid', 'already_processed', true);
  END IF;

  IF v_booking.payment_status = 'refund_required' THEN
    RETURN json_build_object('ok', false, 'status', 'refund_required',
      'error', 'refund_required');
  END IF;

  IF v_booking.status = 'cancelled' THEN
    UPDATE bookings
       SET payment_status        = 'refund_required',
           paymob_transaction_id = coalesce(v_booking.paymob_transaction_id,
                                            p_paymob_transaction_id)
     WHERE id = v_booking.id;
    RETURN json_build_object('ok', false, 'status', 'refund_required',
      'error', 'booking_cancelled');
  END IF;

  IF v_booking.payment_status <> 'pending' THEN
    RETURN json_build_object('ok', false, 'status', v_booking.payment_status,
      'error', 'invalid_state');
  END IF;

  IF v_booking.barber_id IS NULL OR v_booking.booking_date IS NULL
     OR v_booking.booking_time IS NULL THEN
    UPDATE bookings
       SET payment_status        = 'refund_required',
           paymob_transaction_id = coalesce(v_booking.paymob_transaction_id,
                                            p_paymob_transaction_id)
     WHERE id = v_booking.id;
    RETURN json_build_object('ok', false, 'status', 'refund_required',
      'error', 'slot_metadata_missing');
  END IF;

  v_expected_slots := GREATEST(1,
    ceil(coalesce(v_booking.duration_min, 30)::numeric / 30)::int);

  -- Claim all covered slots atomically (same pattern as create_cash_booking_with_benefits)
  INSERT INTO barber_availability (barber_id, date_key, slot, is_booked, booking_id)
  SELECT v_booking.barber_id,
         v_booking.booking_date,
         (v_booking.booking_time + (n * interval '30 minutes'))::time,
         true,
         v_booking.id
  FROM generate_series(0, v_expected_slots - 1) AS n
  ON CONFLICT (barber_id, date_key, slot) DO UPDATE
    SET is_booked  = true,
        booking_id = excluded.booking_id
    WHERE barber_availability.is_booked = false;

  GET DIAGNOSTICS v_slot_rows = row_count;
  IF v_slot_rows < v_expected_slots THEN
    UPDATE bookings
       SET payment_status        = 'refund_required',
           paymob_transaction_id = coalesce(v_booking.paymob_transaction_id,
                                            p_paymob_transaction_id)
     WHERE id = v_booking.id;
    RETURN json_build_object('ok', false, 'status', 'refund_required',
      'error', 'slot_unavailable');
  END IF;

  UPDATE bookings
     SET payment_status        = 'paid',
         paymob_transaction_id = p_paymob_transaction_id,
         paid_at               = coalesce(paid_at, now())
   WHERE id = v_booking.id;

  IF v_booking.applied_promo_code IS NOT NULL THEN
    UPDATE promo_codes SET status = 'used'
     WHERE code = v_booking.applied_promo_code AND status = 'active';
  END IF;

  RETURN json_build_object('ok', true, 'status', 'paid', 'already_processed', false);
END;
$$;

-- Note: release_barber_slot_for_booking (migration 0023) releases all slots
-- for a booking via WHERE booking_id = p_booking_id — no change required.
-- Adding more rows per booking_id is handled automatically by that UPDATE.
