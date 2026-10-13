-- FIX 2.3: RPC for releasing barber_availability slot when a booking is cancelled
-- Called from cancelBooking in BookingContext to ensure slot is freed even for cash bookings.
create or replace function release_barber_slot_for_booking(p_booking_id uuid)
returns void language plpgsql security definer as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if not exists (select 1 from bookings where id = p_booking_id and user_id = auth.uid()) then
    raise exception 'Unauthorized';
  end if;
  update barber_availability
     set is_booked = false, booking_id = null
   where booking_id = p_booking_id;
end;
$$;
grant execute on function release_barber_slot_for_booking(uuid) to authenticated;
