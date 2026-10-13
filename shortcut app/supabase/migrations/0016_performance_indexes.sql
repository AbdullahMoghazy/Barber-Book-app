-- ============================================================
-- Migration 0016 — Performance indexes (DB-3)
-- ============================================================

-- Covers the most common query: fetch user's bookings sorted by date.
-- INCLUDE columns satisfy the query without a heap fetch.
create index if not exists idx_bookings_user_created
  on bookings (user_id, created_at desc)
  include (status, payment_status, shop_name, service_label, booking_date, booking_time);

-- Covers slot availability lookups during booking.
-- Partial index only indexes unbooked rows — much smaller than a full index.
create index if not exists idx_avail_unbooked
  on barber_availability (barber_id, date_key, slot)
  where is_booked = false;

-- Covers barber review aggregate lookups by shop + barber name.
create index if not exists idx_barber_reviews_shop_name
  on barber_reviews (shop_id, barber_name);
