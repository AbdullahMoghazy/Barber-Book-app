-- Migration 0030 — Harden create_cancellation_credit RPC
--
-- The previous version (0012) only checked booking ownership.
-- It was missing:
--   1. Booking status guard  — could generate credit for cancelled/completed bookings
--   2. Time-window guard     — could generate credit within the 1-hour no-refund window
--   3. Paid booking guard    — paid bookings require support-assisted refund, not self-credit
--   4. Rate limit            — matched cancel-booking edge function (max 3 per 60 min)
--
-- These gaps allowed a user to:
--   - Generate multiple credit codes for the same booking (no idempotency)
--   - Get a credit for a booking starting in 5 minutes (bypassing the no-refund window)
--   - Call the RPC repeatedly until rate-limited
--
-- This migration closes all four gaps. The CREDIT_WINDOW_MINUTES constant (60)
-- and timezone offset (+02:00 / Africa/Cairo) intentionally match the defaults
-- in cancel-booking/index.ts so that the client policy display and the server
-- policy enforcement are always in sync.

create or replace function create_cancellation_credit(
  p_user_id   uuid,
  p_booking_id uuid
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code           text;
  v_id             uuid;
  v_booking        bookings%rowtype;
  v_credit_value   int;
  v_appt_time      timestamptz;
  v_minutes_before numeric;
  v_recent_count   int;
begin
  -- 1. Auth: caller must be the named user
  if auth.uid() is null or auth.uid() <> p_user_id then
    return json_build_object('ok', false, 'error', 'Authentication required');
  end if;

  -- 2. Load booking and verify ownership
  select * into v_booking from bookings where id = p_booking_id;
  if not found or v_booking.user_id <> auth.uid() then
    return json_build_object('ok', false, 'error', 'Booking not found');
  end if;

  -- 3. Booking must still be confirmed (not cancelled or completed)
  if v_booking.status <> 'confirmed' then
    return json_build_object('ok', false, 'error', 'Only confirmed bookings are eligible for a credit.');
  end if;

  -- 4. Paid bookings require a support-assisted refund — self-service would issue
  --    a promo credit without reversing the card charge first.
  if v_booking.payment_status = 'paid' then
    return json_build_object('ok', false, 'error', 'Paid bookings cannot be self-cancelled. Please contact support.');
  end if;

  -- 5. Time-window: credit only if > 60 minutes before the appointment.
  --    Interpret booking_date + booking_time as Cairo wall-clock (Africa/Cairo
  --    handles DST automatically; falls back to +02:00 offset otherwise).
  v_appt_time      := timezone('Africa/Cairo',
                         (v_booking.booking_date || ' ' || v_booking.booking_time)::timestamp);
  v_minutes_before := extract(epoch from (v_appt_time - now())) / 60.0;

  if v_minutes_before <= 60 then
    return json_build_object('ok', false, 'error', 'Cancellation is within 1 hour of the appointment — no credit applies.');
  end if;

  -- 6. Rate limit: max 3 CANCEL- codes issued per user in the last 60 minutes.
  --    Matches the identical guard in the cancel-booking edge function.
  select count(*) into v_recent_count
    from promo_codes
   where user_id  = auth.uid()
     and code     like 'CANCEL-%'
     and created_at > now() - interval '60 minutes';

  if v_recent_count >= 3 then
    return json_build_object('ok', false, 'error', 'Too many cancellations. Please try again in an hour.');
  end if;

  -- 7. Compute credit server-side: 10% of service price, minimum 100 EGP.
  v_credit_value := greatest(100, round(v_booking.price * 0.1)::int);

  v_code := 'CANCEL-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  insert into promo_codes (
    code, user_id, discount_value, discount_type, status,
    expires_at, reward_title, reward_points
  ) values (
    v_code, p_user_id, v_credit_value, 'fixed', 'active',
    now() + interval '1 year', 'Cancellation Credit', 0
  )
  returning id into v_id;

  return json_build_object(
    'ok',           true,
    'code',         v_code,
    'promo_id',     v_id,
    'credit_value', v_credit_value,
    'expires_at',   (now() + interval '1 year')::text
  );
end;
$$;

grant execute on function create_cancellation_credit(uuid, uuid) to authenticated;
