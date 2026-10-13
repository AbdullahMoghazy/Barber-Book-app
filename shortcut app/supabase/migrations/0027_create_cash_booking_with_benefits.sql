-- Migration 0027 — Atomic cash booking with optional promo/free-fee handling
--
-- Fixes three client-side race conditions:
-- 1. Promo codes could be redeemed before the slot was actually secured.
-- 2. Free booking passes could remain undecremented if the client failed mid-flow.
-- 3. Cash bookings were not persisting service_ids consistently.
--
-- This RPC validates any free-fee / promo benefit, claims the slot, applies the
-- benefit, and inserts the booking inside one transaction.

create or replace function create_cash_booking_with_benefits(
  p_shop_id uuid,
  p_barber_id uuid,
  p_date_key date,
  p_slot time,
  p_shop_name text,
  p_barber_name text,
  p_service_label text default null,
  p_service_ids text default null,
  p_price int default 0,
  p_customer_name text default null,
  p_promo_code text default null,
  p_use_free_fee boolean default false
)
returns json
language plpgsql
security definer
as $$
declare
  v_booking_id uuid := gen_random_uuid();
  v_rows int;
  v_promo promo_codes%rowtype;
  v_promo_code text := nullif(upper(trim(coalesce(p_promo_code, ''))), '');
  v_free_fees int;
  v_remaining_free_fees int := null;
  v_created_at timestamptz;
begin
  if auth.uid() is null then
    return json_build_object('ok', false, 'error', 'Authentication required');
  end if;

  if p_use_free_fee and v_promo_code is not null then
    return json_build_object('ok', false, 'error', 'Choose either a free booking credit or a promo code, not both.');
  end if;

  if p_use_free_fee then
    select free_fees into v_free_fees
      from user_stats
     where user_id = auth.uid()
     for update;

    if coalesce(v_free_fees, 0) <= 0 then
      return json_build_object('ok', false, 'error', 'Your free booking credit is no longer available.');
    end if;
  end if;

  if v_promo_code is not null then
    select * into v_promo
      from promo_codes
     where code = v_promo_code
     for update;

    if not found then
      return json_build_object('ok', false, 'error', 'Promo code not found.');
    end if;
    if v_promo.status <> 'active' then
      return json_build_object('ok', false, 'error', 'This promo code has already been used or expired.');
    end if;
    if v_promo.expires_at is not null and v_promo.expires_at < now() then
      update promo_codes set status = 'expired' where id = v_promo.id;
      return json_build_object('ok', false, 'error', 'This promo code has expired.');
    end if;
    if v_promo.user_id is not null and v_promo.user_id <> auth.uid() then
      return json_build_object('ok', false, 'error', 'This promo code is not assigned to your account.');
    end if;
  end if;

  insert into barber_availability (barber_id, date_key, slot, is_booked, booking_id)
  values (p_barber_id, p_date_key, p_slot, true, v_booking_id)
  on conflict (barber_id, date_key, slot) do update
    set is_booked = true, booking_id = excluded.booking_id
    where barber_availability.is_booked = false;

  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    return json_build_object('ok', false, 'error', 'slot_taken');
  end if;

  if p_use_free_fee then
    update user_stats
       set free_fees = free_fees - 1,
           updated_at = now()
     where user_id = auth.uid()
     returning free_fees into v_remaining_free_fees;
  end if;

  if v_promo_code is not null then
    update promo_codes
       set status = 'used'
     where id = v_promo.id;
  end if;

  insert into bookings (
    id,
    user_id,
    shop_id,
    barber_id,
    shop_name,
    barber_name,
    service_id,
    service_ids,
    service_label,
    customer_name,
    booking_date,
    booking_time,
    price,
    status,
    payment_method,
    payment_status,
    applied_promo_code
  ) values (
    v_booking_id,
    auth.uid(),
    p_shop_id,
    p_barber_id,
    p_shop_name,
    p_barber_name,
    null,
    nullif(p_service_ids, ''),
    p_service_label,
    nullif(trim(coalesce(p_customer_name, '')), ''),
    p_date_key,
    p_slot,
    p_price,
    'confirmed',
    'cash',
    'pending',
    v_promo_code
  )
  returning created_at into v_created_at;

  return json_build_object(
    'ok', true,
    'free_fees_remaining', v_remaining_free_fees,
    'booking', json_build_object(
      'id', v_booking_id,
      'shop_id', p_shop_id,
      'barber_id', p_barber_id,
      'service_id', null,
      'service_ids', nullif(p_service_ids, ''),
      'service_label', p_service_label,
      'shop_name', p_shop_name,
      'barber_name', p_barber_name,
      'booking_date', p_date_key,
      'booking_time', to_char(p_slot, 'HH24:MI:SS'),
      'price', p_price,
      'created_at', v_created_at,
      'status', 'confirmed',
      'payment_status', 'pending'
    )
  );
end;
$$;

grant execute on function create_cash_booking_with_benefits(
  uuid,
  uuid,
  date,
  time,
  text,
  text,
  text,
  text,
  int,
  text,
  text,
  boolean
) to authenticated;
