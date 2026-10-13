-- FIX 1.2: Prevent clients from updating queue position and other locked columns
-- This stops users from setting position=1 to skip the queue via direct REST PATCH.
revoke update (position, shop_id, joined_at, finished_at, user_id, guest_name, guest_phone)
  on queue_entries from authenticated, anon;

-- Restrict the update_own_queue policy: clients may only transition their own
-- 'waiting'/'almost'/'ready' entry to 'cancelled'. No other field changes allowed.
drop policy if exists "update_own_queue" on queue_entries;
create policy "update_own_queue" on queue_entries for update to authenticated
  using (auth.uid() = user_id and status in ('waiting', 'almost', 'ready'))
  with check (auth.uid() = user_id and status = 'cancelled');
