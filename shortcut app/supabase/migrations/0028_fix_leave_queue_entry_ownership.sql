-- Migration 0028 — Require guest ownership proof when leaving queue entries
--
-- The original leave_queue_entry(uuid) RPC allowed anonymous callers to cancel
-- any guest queue entry if they knew the UUID. Match get_queue_entry() by
-- requiring the guest phone for guest-owned entries.

drop function if exists leave_queue_entry(uuid);

create or replace function leave_queue_entry(
  p_entry_id uuid,
  p_guest_phone text default null
)
returns json
language plpgsql
security definer
as $$
declare
  v queue_entries%rowtype;
begin
  select * into v from queue_entries where id = p_entry_id for update;

  if not found then
    return json_build_object('ok', false, 'error', 'Entry not found.');
  end if;

  if v.user_id is not null then
    if auth.uid() is null or auth.uid() <> v.user_id then
      return json_build_object('ok', false, 'error', 'Unauthorized');
    end if;
  else
    if normalize_phone(p_guest_phone) <> v.guest_phone then
      return json_build_object('ok', false, 'error', 'Unauthorized');
    end if;
  end if;

  if v.status in ('done', 'cancelled') then
    return json_build_object('ok', true, 'already', true);
  end if;

  update queue_entries
     set status = 'cancelled',
         finished_at = now()
   where id = p_entry_id;

  return json_build_object('ok', true);
end;
$$;

grant execute on function leave_queue_entry(uuid, text) to anon, authenticated;
