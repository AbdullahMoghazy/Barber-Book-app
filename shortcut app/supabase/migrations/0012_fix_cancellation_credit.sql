-- ============================================================
-- Migration 0012 — Fix create_cancellation_credit RPC (H-7)
--
-- Removes the client-trusted p_refund_value parameter.
-- Credit value is now computed server-side from the booking's
-- actual price (10%, minimum 100 EGP), matching the logic in
-- cancel-booking/index.ts.
-- ============================================================

-- Drop the old 3-param signature (grants are removed automatically)
drop function if exists create_cancellation_credit(uuid, uuid, int);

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
  v_code         text;
  v_id           uuid;
  v_booking      bookings%rowtype;
  v_credit_value int;
begin
  if auth.uid() is null or auth.uid() <> p_user_id then
    return json_build_object('ok', false, 'error', 'Authentication required');
  end if;

  select * into v_booking from bookings where id = p_booking_id;
  if not found or v_booking.user_id <> auth.uid() then
    return json_build_object('ok', false, 'error', 'Booking not found');
  end if;

  -- Compute credit server-side: 10% of service price, minimum 100 EGP.
  -- price is stored in EGP as an integer.
  v_credit_value := greatest(100, round(v_booking.price * 0.1)::int);

  v_code := 'CANCEL-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  insert into promo_codes (
    code, user_id, discount_value, discount_type, status,
    expires_at, reward_title, reward_points
  )
  values (
    v_code, p_user_id, v_credit_value, 'fixed', 'active',
    now() + interval '1 year', 'Cancellation Credit', 0
  )
  returning id into v_id;

  return json_build_object(
    'ok', true,
    'code', v_code,
    'promo_id', v_id,
    'credit_value', v_credit_value,
    'expires_at', (now() + interval '1 year')::text
  );
end;
$$;

grant execute on function create_cancellation_credit(uuid, uuid) to authenticated;
