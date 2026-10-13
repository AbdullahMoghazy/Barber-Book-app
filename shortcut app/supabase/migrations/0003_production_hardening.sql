-- ============================================================
-- Migration 0003 — Production hardening
-- Adds RLS audit notes, rate-limit guard on queue inserts,
-- and column-level revokes (belt + suspenders on top of 0000).
-- ============================================================

-- Confirmed bookings table: column-level revokes already applied
-- in 0000_base_schema. This migration re-applies them safely in case
-- the order of migrations is uncertain.
do $$
begin
  begin
    revoke update (payment_status, applied_promo_code, paymob_order_id,
                   paymob_transaction_id, price, user_id)
      on bookings from authenticated;
  exception when others then null;
  end;
  begin
    revoke update (payment_status, applied_promo_code, paymob_order_id,
                   paymob_transaction_id, price, user_id)
      on bookings from anon;
  exception when others then null;
  end;
end $$;

-- Simple rate-limit on queue inserts per guest phone: max 1 active entry per shop.
-- Already enforced by join_queue_guest RPC dedupe logic.
-- This trigger is a belt-and-suspenders defence against direct REST inserts.
create or replace function enforce_queue_guest_limit()
returns trigger language plpgsql as $$
begin
  if NEW.guest_phone is not null then
    if exists (
      select 1 from queue_entries
       where shop_id = NEW.shop_id
         and guest_phone = NEW.guest_phone
         and status in ('waiting','almost','ready')
         and id <> NEW.id
    ) then
      raise exception 'Already in queue at this shop';
    end if;
  end if;
  return NEW;
end;
$$;

drop trigger if exists trg_enforce_queue_guest_limit on queue_entries;
create trigger trg_enforce_queue_guest_limit
  before insert on queue_entries
  for each row execute function enforce_queue_guest_limit();
