-- ============================================================
-- Migration 0013 — Barber review booking validation (DB-1)
--
-- Adds a BEFORE INSERT trigger on barber_reviews that mirrors
-- the trg_validate_review_insert pattern on the reviews table.
--
-- Validates:
--   • booking_id (when provided) exists in bookings
--   • bookings.user_id matches the review's user_id
--   • bookings.status = 'completed'
-- ============================================================

create or replace function validate_barber_review_insert()
returns trigger
language plpgsql
as $$
declare
  v_booking bookings%rowtype;
begin
  if NEW.booking_id is not null then
    select * into v_booking from bookings where id = NEW.booking_id;

    if not found then
      raise exception 'Booking not found';
    end if;

    if v_booking.user_id <> NEW.user_id then
      raise exception 'Cannot review a booking that is not yours';
    end if;

    if v_booking.status <> 'completed' then
      raise exception 'Can only review a completed booking';
    end if;
  end if;

  return NEW;
end;
$$;

drop trigger if exists trg_validate_barber_review_insert on barber_reviews;
create trigger trg_validate_barber_review_insert
  before insert on barber_reviews
  for each row execute function validate_barber_review_insert();
