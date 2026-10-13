-- FIX 3.1: Bulk slot fetch for multiple barbers — reduces N RPC calls to 1
-- Replaces the per-barber get_barber_booked_slots calls in LuxuryBookingScreen auto-refresh.
create or replace function get_slots_for_date(
  p_barber_ids uuid[],
  p_date_key   date
)
returns table (barber_id uuid, slot time, is_booked boolean)
language sql security definer stable as $$
  select barber_id, slot, is_booked
    from barber_availability
   where barber_id = any(p_barber_ids)
     and date_key = p_date_key;
$$;
grant execute on function get_slots_for_date(uuid[], date) to anon, authenticated;
