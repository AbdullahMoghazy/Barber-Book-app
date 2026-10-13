-- ============================================================
-- Migration 0005 — Payment status state machine
--
-- Adds:
--   - bookings.paid_at timestamp (when payment first confirmed)
--   - mark_booking_paid(): only transitions pending → paid, idempotent
--   - mark_booking_failed(): only transitions pending → failed
--
-- These prevent out-of-order webhooks from flipping a paid booking
-- back to failed.
-- ============================================================

alter table bookings
  add column if not exists paid_at timestamptz;

create or replace function mark_booking_paid(
  p_booking_id           uuid,
  p_paymob_transaction_id bigint
)
returns boolean language plpgsql security definer
set search_path = public as $$
declare v_rows int;
begin
  update bookings
     set payment_status        = 'paid',
         paymob_transaction_id = p_paymob_transaction_id,
         paid_at               = coalesce(paid_at, now())
   where id = p_booking_id
     and payment_status in ('pending', 'paid')  -- idempotent on paid
     and not (payment_status = 'paid' and paid_at is not null and paymob_transaction_id is not null);

  get diagnostics v_rows = row_count;
  return v_rows > 0;
end;
$$;

-- Service role only; no client grant needed (webhook uses service key)

create or replace function mark_booking_failed(
  p_booking_id           uuid,
  p_paymob_transaction_id bigint
)
returns boolean language plpgsql security definer
set search_path = public as $$
declare v_rows int;
begin
  -- Only mark failed if still pending. A booking that's already paid stays paid.
  update bookings
     set payment_status        = 'failed',
         paymob_transaction_id = coalesce(paymob_transaction_id, p_paymob_transaction_id)
   where id = p_booking_id
     and payment_status = 'pending';

  get diagnostics v_rows = row_count;
  return v_rows > 0;
end;
$$;
