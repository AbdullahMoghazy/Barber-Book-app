-- ============================================================
-- Migration 0007 — Restrict client booking status updates
--
-- Without this, authenticated users could POST a PATCH to
--   /rest/v1/bookings?id=eq.<their_booking_id>
-- with body { "status": "completed" } and unlock the review
-- flow for a service they never received.
--
-- Fix: the with check clause now enforces that the only status
-- value a client can write is 'cancelled'. The using clause
-- additionally restricts edits to 'confirmed' rows so that
-- already-cancelled/completed bookings are immutable via REST.
-- The cancel-booking edge function uses SERVICE_ROLE_KEY and
-- bypasses RLS entirely, so it is unaffected.
-- ============================================================

drop policy if exists "update_own_bookings" on bookings;

create policy "update_own_bookings" on bookings for update
  -- USING: only rows still in 'confirmed' state are eligible
  using (auth.uid() = user_id and status = 'confirmed')
  -- WITH CHECK: the only permitted transition is confirmed → cancelled
  with check (auth.uid() = user_id and status = 'cancelled');
