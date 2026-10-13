-- ============================================================
-- Migration 0011 — Barber reviews
--
-- Adds a barber_reviews table so users can rate the individual
-- who served them (separate from the shop review in `reviews`).
--
-- Mirrors the pattern used for shop reviews:
--   • barber_reviews table with RLS
--   • refresh_barber_rating trigger keeps barbers.rating and
--     barbers.review_count in sync on insert / update / delete
--   • submit_barber_review SECURITY DEFINER RPC for safe inserts
-- ============================================================

-- ─── Table ───────────────────────────────────────────────────
create table if not exists barber_reviews (
  id           uuid        primary key default gen_random_uuid(),
  user_id      uuid        not null references auth.users(id) on delete cascade,
  booking_id   uuid        references bookings(id) on delete set null,
  shop_id      uuid        references shops(id) on delete set null,
  barber_name  text        not null,
  rating       int         not null check (rating between 1 and 5),
  created_at   timestamptz not null default now()
);

alter table barber_reviews enable row level security;

drop policy if exists "public_read_barber_reviews" on barber_reviews;
drop policy if exists "insert_own_barber_reviews"  on barber_reviews;

-- Anyone can read barber ratings (shown on barber cards)
create policy "public_read_barber_reviews" on barber_reviews
  for select using (true);

-- Only authenticated users can insert their own review
create policy "insert_own_barber_reviews" on barber_reviews
  for insert to authenticated
  with check (auth.uid() = user_id);

create index if not exists idx_barber_reviews_lookup
  on barber_reviews (shop_id, barber_name);

-- ─── Trigger function ────────────────────────────────────────
-- Recalculates barbers.rating and barbers.review_count by
-- matching on shop_id + name after any change to barber_reviews.
create or replace function refresh_barber_rating()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_shop_id     uuid;
  v_barber_name text;
begin
  if TG_OP = 'DELETE' then
    v_shop_id     := OLD.shop_id;
    v_barber_name := OLD.barber_name;
  else
    v_shop_id     := NEW.shop_id;
    v_barber_name := NEW.barber_name;
  end if;

  if v_shop_id is null or v_barber_name is null then
    return coalesce(NEW, OLD);
  end if;

  update barbers
  set
    rating       = coalesce((
                     select round(avg(rating)::numeric, 1)
                     from barber_reviews
                     where shop_id     = v_shop_id
                       and barber_name = v_barber_name
                   ), 0),
    review_count = (
                     select count(*)::int
                     from barber_reviews
                     where shop_id     = v_shop_id
                       and barber_name = v_barber_name
                   )
  where shop_id = v_shop_id
    and name    = v_barber_name;

  return coalesce(NEW, OLD);
end;
$$;

drop trigger if exists trg_refresh_barber_rating on barber_reviews;
create trigger trg_refresh_barber_rating
  after insert or update or delete on barber_reviews
  for each row execute function refresh_barber_rating();

-- ─── RPC ─────────────────────────────────────────────────────
-- Called by ReviewScreen after the user rates the barber.
-- Validates ownership, prevents duplicate reviews per booking,
-- inserts the row, then the trigger above updates barbers.rating.
create or replace function submit_barber_review(
  p_booking_id  uuid,
  p_shop_id     uuid,
  p_barber_name text,
  p_rating      int
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id   uuid := auth.uid();
  v_review_id uuid;
begin
  if v_user_id is null then
    raise exception 'Not authenticated';
  end if;

  if p_barber_name is null or trim(p_barber_name) = '' then
    raise exception 'Barber name is required';
  end if;

  if p_rating < 1 or p_rating > 5 then
    raise exception 'Rating must be between 1 and 5';
  end if;

  -- Verify the booking belongs to this user
  if p_booking_id is not null then
    if not exists (
      select 1 from bookings
      where id      = p_booking_id
        and user_id = v_user_id
    ) then
      raise exception 'Cannot review a booking that is not yours';
    end if;

    -- One barber review per booking
    if exists (
      select 1 from barber_reviews
      where booking_id = p_booking_id
        and user_id    = v_user_id
    ) then
      raise exception 'You have already reviewed this barber for this booking';
    end if;
  end if;

  insert into barber_reviews (user_id, booking_id, shop_id, barber_name, rating)
  values (v_user_id, p_booking_id, p_shop_id, trim(p_barber_name), p_rating)
  returning id into v_review_id;

  return jsonb_build_object('ok', true, 'review_id', v_review_id);
end;
$$;
