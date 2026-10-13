-- ============================================================
-- Migration 0014 — Fix queue position race condition (DB-2)
--
-- The original set_queue_position() computed max(position)+1
-- without locking, so two concurrent inserts for the same shop
-- could read the same max and both receive the same position.
--
-- Fix: acquire a transaction-scoped advisory lock keyed on the
-- shop before reading max(position), serialising concurrent
-- inserts per shop within the same Postgres transaction.
-- ============================================================

create or replace function set_queue_position()
returns trigger
language plpgsql
as $$
declare
  v_pos int;
begin
  -- Serialise concurrent inserts for the same shop.
  -- pg_advisory_xact_lock is released automatically at transaction end.
  perform pg_advisory_xact_lock(hashtext('queue_pos:' || NEW.shop_id::text));

  select coalesce(max(position), 0) + 1 into v_pos
    from queue_entries
   where shop_id = NEW.shop_id
     and status in ('waiting', 'almost', 'ready');

  NEW.position := v_pos;
  NEW.status := case
    when v_pos = 1 then 'ready'
    when v_pos <= 2 then 'almost'
    else 'waiting'
  end;

  return NEW;
end;
$$;
