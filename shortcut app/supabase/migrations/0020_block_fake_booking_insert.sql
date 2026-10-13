-- FIX 1.1: Block fake completed/paid status on INSERT
-- Authenticated clients must always insert with status='confirmed' and payment_status='pending'.
-- Service role bypasses this check (webhooks, admin).
create or replace function guard_booking_insert()
returns trigger language plpgsql security definer as $$
begin
  if current_setting('role', true) = 'service_role' then
    return NEW;
  end if;
  if NEW.status <> 'confirmed' then
    raise exception 'Bookings must be inserted with status=confirmed';
  end if;
  if NEW.payment_status <> 'pending' then
    raise exception 'Bookings must be inserted with payment_status=pending';
  end if;
  return NEW;
end;
$$;

drop trigger if exists trg_guard_booking_insert on bookings;
create trigger trg_guard_booking_insert
  before insert on bookings
  for each row execute function guard_booking_insert();
