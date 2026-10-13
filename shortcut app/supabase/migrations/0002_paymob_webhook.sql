-- ============================================================
-- Migration 0002 — Paymob webhook hardening
-- ============================================================

-- Idempotent state-machine update: only advance from 'pending'.
-- Prevents a late 'failed' webhook from overwriting a 'paid' booking.
create or replace function advance_payment_status(
  p_booking_id     uuid,
  p_new_status     text,
  p_transaction_id bigint
)
returns boolean language plpgsql security definer as $$
declare v_rows int;
begin
  update bookings
     set payment_status        = p_new_status,
         paymob_transaction_id = p_transaction_id
   where id             = p_booking_id
     and payment_status = 'pending'
     and p_new_status   in ('paid','failed');
  get diagnostics v_rows = row_count;
  return v_rows > 0;
end;
$$;
