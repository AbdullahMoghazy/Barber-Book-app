-- ============================================================
-- Migration 0009 — book_barber_slot: enforce booking ownership
--
-- Before this fix any authenticated user could call
-- book_barber_slot with a foreign p_booking_id, hijacking a
-- slot on behalf of another user's booking.
-- ============================================================

create or replace function book_barber_slot(
  p_barber_id uuid, p_date_key date, p_slot time, p_booking_id uuid
)
returns json language plpgsql security definer as $$
declare v_rows int;
begin
  if auth.uid() is null then
    return json_build_object('ok',false,'error','Authentication required');
  end if;

  -- Verify the booking belongs to the calling user before touching availability.
  -- Without this check any authenticated user can claim a slot for a stranger's booking.
  if not exists (
    select 1 from bookings
     where id = p_booking_id
       and user_id = auth.uid()
  ) then
    return json_build_object('ok',false,'error','Unauthorized');
  end if;

  insert into barber_availability (barber_id, date_key, slot, is_booked, booking_id)
  values (p_barber_id, p_date_key, p_slot, true, p_booking_id)
  on conflict (barber_id, date_key, slot) do update
    set is_booked=true, booking_id=excluded.booking_id
    where barber_availability.is_booked=false;
  get diagnostics v_rows = row_count;
  if v_rows=0 then
    return json_build_object('ok',false,'error','Slot already taken');
  end if;
  return json_build_object('ok',true);
end;
$$;
