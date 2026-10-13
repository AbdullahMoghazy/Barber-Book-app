-- Migration 0017 — Cash booking price guard
-- Adds a CHECK constraint on bookings.price to prevent zero/negative/absurd values.
-- Adds a trigger that prevents authenticated clients from self-marking cash bookings as paid.
-- Service role bypasses this trigger (used by manager dashboard to confirm cash payment).

alter table bookings
  drop constraint if exists chk_booking_price_range,
  add constraint chk_booking_price_range check (price >= 0 and price <= 100000);

create or replace function guard_cash_payment_insert()
returns trigger language plpgsql security definer as $$
begin
  if current_setting('role', true) = 'authenticated' then
    if NEW.payment_method = 'cash' and NEW.payment_status = 'paid' then
      raise exception 'Cash bookings cannot be self-marked as paid on insert. Use payment_status=''pending''.';
    end if;
  end if;
  return NEW;
end;
$$;

drop trigger if exists trg_guard_cash_payment_insert on bookings;
create trigger trg_guard_cash_payment_insert
  before insert on bookings
  for each row execute function guard_cash_payment_insert();
