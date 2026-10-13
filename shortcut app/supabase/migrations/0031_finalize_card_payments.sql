-- Migration 0031 — Atomic card payment finalization
--
-- Fixes:
-- 1. Card payments could be marked paid before the slot was actually secured.
-- 2. A late Paymob success for a locally-cancelled booking could still claim a slot.
-- 3. Legacy slot reads treated pending card bookings as booked before barber_availability
--    had actually been claimed.

create or replace function finalize_card_booking_payment(
  p_booking_id uuid,
  p_paymob_transaction_id bigint
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_booking bookings%rowtype;
  v_slot_rows int := 0;
begin
  select *
    into v_booking
    from bookings
   where id = p_booking_id
   for update;

  if not found then
    return json_build_object('ok', false, 'error', 'booking_not_found');
  end if;

  if v_booking.payment_status = 'paid' then
    return json_build_object('ok', true, 'status', 'paid', 'already_processed', true);
  end if;

  if v_booking.payment_status = 'refund_required' then
    return json_build_object('ok', false, 'status', 'refund_required', 'error', 'refund_required');
  end if;

  if v_booking.status = 'cancelled' then
    update bookings
       set payment_status = 'refund_required',
           paymob_transaction_id = coalesce(v_booking.paymob_transaction_id, p_paymob_transaction_id)
     where id = v_booking.id;

    return json_build_object('ok', false, 'status', 'refund_required', 'error', 'booking_cancelled');
  end if;

  if v_booking.payment_status <> 'pending' then
    return json_build_object('ok', false, 'status', v_booking.payment_status, 'error', 'invalid_state');
  end if;

  if v_booking.barber_id is null or v_booking.booking_date is null or v_booking.booking_time is null then
    update bookings
       set payment_status = 'refund_required',
           paymob_transaction_id = coalesce(v_booking.paymob_transaction_id, p_paymob_transaction_id)
     where id = v_booking.id;

    return json_build_object('ok', false, 'status', 'refund_required', 'error', 'slot_metadata_missing');
  end if;

  insert into barber_availability (barber_id, date_key, slot, is_booked, booking_id)
  values (v_booking.barber_id, v_booking.booking_date, v_booking.booking_time, true, v_booking.id)
  on conflict (barber_id, date_key, slot) do update
    set is_booked = true, booking_id = excluded.booking_id
    where barber_availability.is_booked = false;

  get diagnostics v_slot_rows = row_count;
  if v_slot_rows = 0 then
    update bookings
       set payment_status = 'refund_required',
           paymob_transaction_id = coalesce(v_booking.paymob_transaction_id, p_paymob_transaction_id)
     where id = v_booking.id;

    return json_build_object('ok', false, 'status', 'refund_required', 'error', 'slot_unavailable');
  end if;

  update bookings
     set payment_status = 'paid',
         paymob_transaction_id = p_paymob_transaction_id,
         paid_at = coalesce(paid_at, now())
   where id = v_booking.id;

  if v_booking.applied_promo_code is not null then
    update promo_codes
       set status = 'used'
     where code = v_booking.applied_promo_code
       and status = 'active';
  end if;

  return json_build_object('ok', true, 'status', 'paid', 'already_processed', false);
end;
$$;

create or replace function get_barber_booked_slots(
  p_barber_id uuid,
  p_date_key date
)
returns table (slot text)
language sql
security definer
stable
set search_path = public
as $$
  select to_char(ba.slot, 'HH24:MI')
    from barber_availability ba
   where ba.barber_id = p_barber_id
     and ba.date_key = p_date_key
     and ba.is_booked = true
   order by ba.slot;
$$;

grant execute on function get_barber_booked_slots(uuid, date) to anon, authenticated;
