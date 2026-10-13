-- ============================================================
-- Migration 0015 — Add ownership check to get_queue_entry (H-6)
--
-- The original RPC accepted any UUID and returned entry status
-- with no ownership verification — anyone who knew the UUID
-- could poll any queue entry.
--
-- Fix adds a second optional parameter p_guest_phone and enforces:
--   • Authenticated entries: auth.uid() must equal entry.user_id
--   • Guest entries:         normalize_phone(p_guest_phone) must
--                            equal entry.guest_phone
--
-- The old single-param signature is dropped so existing callers
-- are forced to update. Calling with just p_entry_id still works
-- for authenticated entries (p_guest_phone defaults to NULL).
-- ============================================================

-- Drop old no-ownership-check signature; grants are removed automatically.
drop function if exists get_queue_entry(uuid);

create or replace function get_queue_entry(
  p_entry_id    uuid,
  p_guest_phone text default null
)
returns json
language plpgsql
security definer
as $$
declare
  v queue_entries%rowtype;
begin
  select * into v from queue_entries where id = p_entry_id;

  if not found then
    return json_build_object('ok', false, 'error', 'Entry not found.');
  end if;

  -- Ownership check
  if v.user_id is not null then
    -- Authenticated entry: caller must be the owning user.
    if auth.uid() is null or auth.uid() <> v.user_id then
      return json_build_object('ok', false, 'error', 'Unauthorized');
    end if;
  else
    -- Guest entry: caller must supply the correct phone.
    if normalize_phone(p_guest_phone) <> v.guest_phone then
      return json_build_object('ok', false, 'error', 'Unauthorized');
    end if;
  end if;

  return json_build_object(
    'ok',          true,
    'id',          v.id,
    'shop_id',     v.shop_id,
    'shop_name',   v.shop_name,
    'position',    v.position,
    'status',      v.status,
    'joined_at',   v.joined_at,
    'finished_at', v.finished_at
  );
end;
$$;

grant execute on function get_queue_entry(uuid, text) to anon, authenticated;
