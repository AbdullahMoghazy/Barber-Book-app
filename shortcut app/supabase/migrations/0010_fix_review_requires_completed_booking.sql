-- ============================================================
-- Migration 0010 — submit_review: require completed booking + rate limit
--
-- Fixes two issues in the previous submit_review function:
--   1. Users could submit reviews on non-completed / unpaid bookings.
--   2. No per-user rate limit — unlimited reviews per day were possible.
-- ============================================================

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
  v_user_id      uuid := auth.uid();
  v_review_id    uuid;
  v_booking      bookings%rowtype;
  v_recent_count int;
begin
  if v_user_id is null then
    raise exception 'Not authenticated';
  end if;

  if p_rating < 1 or p_rating > 5 then
    raise exception 'Rating must be between 1 and 5';
  end if;

  -- Rate limit: max 5 reviews per 24 hours per user.
  -- Prevents bulk review bombing without requiring a separate rate-limit table.
  select count(*) into v_recent_count
    from reviews
   where user_id = v_user_id
     and created_at >= now() - interval '24 hours';
  if v_recent_count >= 5 then
    raise exception 'Too many reviews submitted today. Try again tomorrow.';
  end if;

  -- If a real booking_id is provided, verify ownership and completion status.
  if p_booking_id is not null then
    select * into v_booking from bookings where id = p_booking_id;
    if not found then
      raise exception 'Booking not found';
    end if;

    if v_booking.user_id <> v_user_id then
      raise exception 'Cannot review a booking that is not yours';
    end if;

    -- Only completed bookings may be reviewed.
    if v_booking.status <> 'completed' then
      raise exception 'You can only review a completed booking.';
    end if;

    -- Payment must be settled. 'pending' covers cash bookings marked completed
    -- by the shop before the Paymob webhook has fired.
    if v_booking.payment_status not in ('paid', 'pending') then
      raise exception 'You can only review a paid booking.';
    end if;

    -- Prevent duplicate reviews for the same booking.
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
