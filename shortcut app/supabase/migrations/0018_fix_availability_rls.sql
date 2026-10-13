-- Migration 0018 — Restrict barber_availability public read
-- Removes booking_id from columns visible to anonymous and authenticated users.
-- Only service role needs booking_id. Clients only need to know if a slot is booked.

drop policy if exists "public_read_availability" on barber_availability;

revoke select on barber_availability from anon;
grant select (id, barber_id, date_key, slot, is_booked) on barber_availability to anon;

revoke select on barber_availability from authenticated;
grant select (id, barber_id, date_key, slot, is_booked) on barber_availability to authenticated;

create policy "public_read_availability" on barber_availability for select using (true);
