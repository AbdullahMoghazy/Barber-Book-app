-- ============================================================
-- Migration 0008 — Live shop ratings from reviews
--
-- Adds a SECURITY DEFINER RPC `submit_review` that:
--   1. Inserts the review row (with shop_id)
--   2. Recalculates the shop's aggregate rating and review_count
--      atomically — clients cannot write to `shops` directly.
--
-- Also adds a trigger that keeps shops.rating / shops.review_count
-- in sync whenever the reviews table changes (insert/update/delete).
-- ============================================================

-- ─── Trigger function: recalculate shop rating ────────────────
create or replace function refresh_shop_rating()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_shop_id uuid;
begin
  -- Determine which shop was affected
  if TG_OP = 'DELETE' then
    v_shop_id := OLD.shop_id;
  else
    v_shop_id := NEW.shop_id;
  end if;

  if v_shop_id is null then
    return coalesce(NEW, OLD);
  end if;

  update shops
  set
    rating       = coalesce((
                     select round(avg(rating)::numeric, 1)
                     from reviews
                     where shop_id = v_shop_id
                   ), 0),
    review_count = (
                     select count(*)::int
                     from reviews
                     where shop_id = v_shop_id
                   )
  where id = v_shop_id;

  return coalesce(NEW, OLD);
end;
$$;

drop trigger if exists trg_refresh_shop_rating on reviews;
create trigger trg_refresh_shop_rating
  after insert or update or delete on reviews
  for each row execute function refresh_shop_rating();

-- ─── RPC: submit_review ───────────────────────────────────────
-- Callable by authenticated users. Validates ownership, inserts
-- the review, and the trigger above updates the shop rating.
create or replace function submit_review(
  p_booking_id    uuid,
  p_shop_id       uuid,
  p_shop_name     text,
  p_barber_name   text,
  p_service_label text,
  p_rating        int,
  p_comment       text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_review_id uuid;
begin
  if v_user_id is null then
    raise exception 'Not authenticated';
  end if;

  if p_rating < 1 or p_rating > 5 then
    raise exception 'Rating must be between 1 and 5';
  end if;

  -- If a real booking_id is provided, verify it belongs to this user
  if p_booking_id is not null then
    if not exists (
      select 1 from bookings
      where id = p_booking_id
        and user_id = v_user_id
    ) then
      raise exception 'Cannot review a booking that is not yours';
    end if;

    -- Prevent duplicate reviews for the same booking
    if exists (
      select 1 from reviews
      where booking_id = p_booking_id
        and user_id = v_user_id
    ) then
      raise exception 'You have already reviewed this booking';
    end if;
  end if;

  insert into reviews (
    user_id, booking_id, shop_id, shop_name,
    barber_name, service_label, rating, comment
  ) values (
    v_user_id,
    p_booking_id,
    p_shop_id,
    p_shop_name,
    p_barber_name,
    p_service_label,
    p_rating,
    nullif(trim(p_comment), '')
  )
  returning id into v_review_id;

  return jsonb_build_object('ok', true, 'review_id', v_review_id);
end;
$$;
