-- FIX 6.1: Compound index for webhook/RPC queries on barber + date + slot
create index if not exists idx_bookings_barber_date_slot
  on bookings (barber_id, booking_date, booking_time)
  where status = 'confirmed' and payment_status in ('pending', 'paid');

-- FIX 6.2: Index for queue count queries
create index if not exists idx_queue_entries_shop_status
  on queue_entries (shop_id, status)
  where status in ('waiting', 'almost', 'ready');
