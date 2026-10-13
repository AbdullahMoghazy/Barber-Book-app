-- ============================================================
-- Shortcut App — Migration 0001 (RPCs, triggers, indexes)
-- Runs after 0000_base_schema.sql.
-- ============================================================

-- ─── Trigger: create user_stats row on signup ────────────────
create or replace function create_user_stats_on_signup()
returns trigger language plpgsql security definer as $$
begin
  insert into public.user_stats (user_id, free_fees)
  values (NEW.id, 10)
  on conflict (user_id) do nothing;
  return NEW;
end;
$$;

drop trigger if exists trg_create_user_stats on auth.users;
create trigger trg_create_user_stats
  after insert on auth.users
  for each row execute function create_user_stats_on_signup();

-- ─── promo_codes RLS ─────────────────────────────────────────
drop policy if exists "read_own_codes" on promo_codes;
create policy "read_own_codes" on promo_codes for select
  using (auth.uid() = user_id);
create index if not exists idx_promo_codes_user_id on promo_codes (user_id);
create index if not exists idx_promo_code_lookup   on promo_codes (code, status);

-- ─── Block direct client UPDATE on barber_availability ───────
drop policy if exists "no_direct_avail_update" on barber_availability;
create policy "no_direct_avail_update" on barber_availability for update using (false);

-- ─── queue_entries: position sequencing trigger ───────────────
create or replace function next_queue_position(p_shop_id uuid)
returns int language plpgsql as $$
declare v_pos int;
begin
  select coalesce(max(position), 0) + 1 into v_pos
    from queue_entries
   where shop_id = p_shop_id
     and status in ('waiting','almost','ready');
  return v_pos;
end;
$$;

create or replace function set_queue_position()
returns trigger language plpgsql as $$
begin
  NEW.position := next_queue_position(NEW.shop_id);
  NEW.status := case
    when NEW.position = 1 then 'ready'
    when NEW.position <= 2 then 'almost'
    else 'waiting'
  end;
  return NEW;
end;
$$;

drop trigger if exists trg_set_queue_position on queue_entries;
create trigger trg_set_queue_position
  before insert on queue_entries
  for each row execute function set_queue_position();

-- ─── Auto-shift: when entry done/cancelled, everyone above moves up ──
create or replace function shift_queue_positions()
returns trigger language plpgsql security definer as $$
begin
  if (OLD.status in ('waiting','almost','ready'))
     and (NEW.status in ('done','cancelled'))
  then
    update queue_entries
       set position = position - 1,
           status = case
             when position - 1 = 1 then 'ready'
             when position - 1 <= 2 then 'almost'
             else 'waiting'
           end
     where shop_id = OLD.shop_id
       and status in ('waiting','almost','ready')
       and position > OLD.position;
  end if;
  return NEW;
end;
$$;

drop trigger if exists trg_shift_queue_positions on queue_entries;
create trigger trg_shift_queue_positions
  after update of status on queue_entries
  for each row execute function shift_queue_positions();

-- ─── Phone normalization ──────────────────────────────────────
create or replace function normalize_phone(p_phone text)
returns text language plpgsql immutable as $$
declare v text;
begin
  v := regexp_replace(coalesce(p_phone,''), '[\s\-\(\)]', '', 'g');
  if v like '00%' then v := '+' || substring(v from 3);
  elsif v like '01%' then v := '+20' || substring(v from 2);
  end if;
  return v;
end;
$$;

-- ─── join_queue_guest RPC ─────────────────────────────────────
create or replace function join_queue_guest(
  p_shop_id   uuid,
  p_shop_name text,
  p_name      text,
  p_phone     text
)
returns json language plpgsql security definer as $$
declare
  v_phone   text;
  v_name    text;
  v_existing queue_entries%rowtype;
  v_new      queue_entries%rowtype;
begin
  v_phone := normalize_phone(p_phone);
  v_name  := trim(coalesce(p_name,''));

  if length(v_name) < 2 then
    return json_build_object('ok',false,'error','Please enter a valid name.');
  end if;
  if v_phone !~ '^\+\d{7,15}$' then
    return json_build_object('ok',false,'error','Please enter a valid phone number.');
  end if;
  if not exists (select 1 from shops where id = p_shop_id and is_active = true) then
    return json_build_object('ok',false,'error','Shop not found.');
  end if;

  -- Dedupe: return existing waiting entry for this phone at this shop
  select * into v_existing
    from queue_entries
   where shop_id = p_shop_id
     and guest_phone = v_phone
     and status in ('waiting','almost','ready')
   order by joined_at desc limit 1;
  if found then
    return json_build_object(
      'ok',true,'entry_id',v_existing.id,'position',v_existing.position,
      'status',v_existing.status,'joined_at',v_existing.joined_at,'duplicate',true
    );
  end if;

  insert into queue_entries (shop_id, shop_name, guest_name, guest_phone)
  values (p_shop_id, p_shop_name, v_name, v_phone)
  returning * into v_new;

  -- Marketing log
  insert into queue_guests (phone, name, shop_id, shop_name)
  values (v_phone, v_name, p_shop_id, p_shop_name)
  on conflict (phone) do update
    set name=excluded.name, last_seen_at=now(),
        shop_id=excluded.shop_id, shop_name=excluded.shop_name,
        visit_count=queue_guests.visit_count+1;

  return json_build_object(
    'ok',true,'entry_id',v_new.id,'position',v_new.position,
    'status',v_new.status,'joined_at',v_new.joined_at,'duplicate',false
  );
end;
$$;
grant execute on function join_queue_guest(uuid,text,text,text) to anon, authenticated;

-- ─── join_queue_authed RPC (for signed-in users) ─────────────
create or replace function join_queue_authed(
  p_shop_id   uuid,
  p_shop_name text
)
returns json language plpgsql security definer as $$
declare
  v_existing queue_entries%rowtype;
  v_new      queue_entries%rowtype;
begin
  if auth.uid() is null then
    return json_build_object('ok',false,'error','Authentication required');
  end if;
  if not exists (select 1 from shops where id = p_shop_id and is_active = true) then
    return json_build_object('ok',false,'error','Shop not found.');
  end if;
  -- Dedupe
  select * into v_existing from queue_entries
   where shop_id=p_shop_id and user_id=auth.uid() and status in ('waiting','almost','ready')
   order by joined_at desc limit 1;
  if found then
    return json_build_object(
      'ok',true,'entry_id',v_existing.id,'position',v_existing.position,
      'status',v_existing.status,'joined_at',v_existing.joined_at,'duplicate',true
    );
  end if;

  insert into queue_entries (shop_id, shop_name, user_id)
  values (p_shop_id, p_shop_name, auth.uid())
  returning * into v_new;

  return json_build_object(
    'ok',true,'entry_id',v_new.id,'position',v_new.position,
    'status',v_new.status,'joined_at',v_new.joined_at,'duplicate',false
  );
end;
$$;
grant execute on function join_queue_authed(uuid,text) to authenticated;

-- ─── get_queue_entry (poll by entry ID) ──────────────────────
create or replace function get_queue_entry(p_entry_id uuid)
returns json language plpgsql security definer as $$
declare v queue_entries%rowtype;
begin
  select * into v from queue_entries where id = p_entry_id;
  if not found then
    return json_build_object('ok',false,'error','Entry not found.');
  end if;
  return json_build_object(
    'ok',true,'id',v.id,'shop_id',v.shop_id,'shop_name',v.shop_name,
    'position',v.position,'status',v.status,
    'joined_at',v.joined_at,'finished_at',v.finished_at
  );
end;
$$;
grant execute on function get_queue_entry(uuid) to anon, authenticated;

-- ─── leave_queue_entry ────────────────────────────────────────
create or replace function leave_queue_entry(p_entry_id uuid)
returns json language plpgsql security definer as $$
declare v queue_entries%rowtype;
begin
  select * into v from queue_entries where id = p_entry_id for update;
  if not found then
    return json_build_object('ok',false,'error','Entry not found.');
  end if;
  if v.user_id is not null and (auth.uid() is null or auth.uid() <> v.user_id) then
    return json_build_object('ok',false,'error','Unauthorized');
  end if;
  if v.status in ('done','cancelled') then
    return json_build_object('ok',true,'already',true);
  end if;
  update queue_entries set status='cancelled', finished_at=now() where id=p_entry_id;
  return json_build_object('ok',true);
end;
$$;
grant execute on function leave_queue_entry(uuid) to anon, authenticated;

-- ─── get_shop_queue_count ─────────────────────────────────────
create or replace function get_shop_queue_count(p_shop_id uuid)
returns int language plpgsql security definer as $$
declare v int;
begin
  select count(*) into v from queue_entries
   where shop_id=p_shop_id and status in ('waiting','almost','ready');
  return v;
end;
$$;
grant execute on function get_shop_queue_count(uuid) to anon, authenticated;

-- ─── get_barber_booked_slots (was missing — caused silent double-bookings) ──
create or replace function get_barber_booked_slots(p_barber_id uuid, p_date_key date)
returns table(slot text) language plpgsql security definer as $$
begin
  return query
    select to_char(ba.slot,'HH24:MI')
      from barber_availability ba
     where ba.barber_id=p_barber_id and ba.date_key=p_date_key and ba.is_booked=true
    union
    select to_char(b.booking_time,'HH24:MI')
      from bookings b
     where b.barber_id=p_barber_id and b.booking_date=p_date_key
       and b.status<>'cancelled' and b.payment_status<>'failed';
end;
$$;
grant execute on function get_barber_booked_slots(uuid,date) to anon, authenticated;

-- ─── decrement_free_fees (was missing — caused infinite free bookings) ───────
create or replace function decrement_free_fees(p_user_id uuid)
returns int language plpgsql security definer as $$
declare v_remaining int;
begin
  if auth.uid() is null or auth.uid() <> p_user_id then return null; end if;
  update user_stats
     set free_fees=greatest(free_fees-1,0), updated_at=now()
   where user_id=p_user_id and free_fees>0
  returning free_fees into v_remaining;
  if v_remaining is null then
    select free_fees into v_remaining from user_stats where user_id=p_user_id;
  end if;
  return coalesce(v_remaining,0);
end;
$$;
grant execute on function decrement_free_fees(uuid) to authenticated;

-- ─── book_barber_slot ─────────────────────────────────────────
create or replace function book_barber_slot(
  p_barber_id uuid, p_date_key date, p_slot time, p_booking_id uuid
)
returns json language plpgsql security definer as $$
declare v_rows int;
begin
  if auth.uid() is null then
    return json_build_object('ok',false,'error','Authentication required');
  end if;
  insert into barber_availability (barber_id, date_key, slot, is_booked, booking_id)
  values (p_barber_id, p_date_key, p_slot, true, p_booking_id)
  on conflict (barber_id, date_key, slot) do update
    set is_booked=true, booking_id=excluded.booking_id
    where barber_availability.is_booked=false;
  get diagnostics v_rows = row_count;
  if v_rows=0 then
    return json_build_object('ok',false,'error','Slot already taken');
  end if;
  return json_build_object('ok',true);
end;
$$;

-- ─── validate_promo_code ──────────────────────────────────────
create or replace function validate_promo_code(p_code text)
returns json language plpgsql security definer as $$
declare v_promo promo_codes%rowtype;
begin
  if auth.uid() is null then
    return json_build_object('ok',false,'error','Authentication required');
  end if;
  select * into v_promo from promo_codes where code=upper(p_code) and status='active';
  if not found then
    return json_build_object('ok',false,'error','Code not found or already used');
  end if;
  if v_promo.expires_at is not null and v_promo.expires_at < now() then
    update promo_codes set status='expired' where id=v_promo.id;
    return json_build_object('ok',false,'error','Code has expired');
  end if;
  if v_promo.user_id is not null and v_promo.user_id <> auth.uid() then
    return json_build_object('ok',false,'error','Code not found or already used');
  end if;
  return json_build_object(
    'ok',true,'code',v_promo.code,
    'discount_value',v_promo.discount_value,
    'discount_type',v_promo.discount_type,
    'expires_at',v_promo.expires_at
  );
end;
$$;

-- ─── redeem_promo_code ────────────────────────────────────────
create or replace function redeem_promo_code(p_code text, p_user_id uuid)
returns json language plpgsql security definer as $$
declare v_promo promo_codes%rowtype;
begin
  if auth.uid() is null or auth.uid()<>p_user_id then
    return json_build_object('ok',false,'error','Unauthorized');
  end if;
  select * into v_promo from promo_codes where code=upper(p_code) for update;
  if not found then return json_build_object('ok',false,'error','Code not found'); end if;
  if v_promo.status<>'active' then
    return json_build_object('ok',false,'error','Code already used or expired');
  end if;
  if v_promo.expires_at is not null and v_promo.expires_at<now() then
    update promo_codes set status='expired' where id=v_promo.id;
    return json_build_object('ok',false,'error','Code has expired');
  end if;
  if v_promo.user_id is not null and v_promo.user_id<>auth.uid() then
    return json_build_object('ok',false,'error','Code not found');
  end if;
  update promo_codes set status='used' where id=v_promo.id;
  return json_build_object('ok',true);
end;
$$;

-- ─── redeem_reward ────────────────────────────────────────────
create or replace function redeem_reward(p_reward_id text)
returns json language plpgsql security definer as $$
declare
  v_title text; v_pts int; v_dval int; v_dtype text; v_prefix text;
  v_earned int; v_spent int; v_avail int;
  v_code text; v_exp timestamptz;
begin
  if auth.uid() is null then
    return json_build_object('ok',false,'error','Authentication required');
  end if;
  case p_reward_id
    when '1' then v_title:='Free Haircut';   v_pts:=5; v_dval:=100; v_dtype:='percentage'; v_prefix:='CUT';
    when '2' then v_title:='Priority Queue'; v_pts:=2; v_dval:=10;  v_dtype:='fixed';      v_prefix:='VIP';
    when '3' then v_title:='20% Off';        v_pts:=3; v_dval:=20;  v_dtype:='percentage'; v_prefix:='SAVE';
    else return json_build_object('ok',false,'error','Invalid reward');
  end case;
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text||':redeem_reward'));
  select count(*)::int into v_earned from bookings
   where user_id=auth.uid() and payment_status='paid' and status<>'cancelled';
  select coalesce(sum(reward_points),0)::int into v_spent from promo_codes where user_id=auth.uid();
  v_avail := v_earned - v_spent;
  if v_avail < v_pts then
    return json_build_object('ok',false,'error','Insufficient points','available',v_avail,'required',v_pts);
  end if;
  if exists (select 1 from promo_codes where user_id=auth.uid() and reward_title=v_title
             and status='active' and (expires_at is null or expires_at>now())) then
    return json_build_object('ok',false,'error','Already have an active code for this reward');
  end if;
  v_code := v_prefix||'-'||upper(encode(gen_random_bytes(5),'hex'));
  v_exp  := now() + interval '1 month';
  insert into promo_codes (user_id,code,reward_title,reward_points,discount_value,discount_type,
    discount_percentage,status,expires_at)
  values (auth.uid(),v_code,v_title,v_pts,v_dval,v_dtype,
    case when v_dtype='percentage' then v_dval else 0 end,'active',v_exp);
  return json_build_object('ok',true,'code',v_code,'expires_at',v_exp::text,
    'reward_title',v_title,'reward_points',v_pts);
end;
$$;
grant execute on function redeem_reward(text) to authenticated;

-- ─── create_cancellation_credit ──────────────────────────────
create or replace function create_cancellation_credit(
  p_user_id uuid, p_booking_id uuid, p_refund_value int
)
returns json language plpgsql security definer as $$
declare v_code text; v_id uuid; v_booking bookings%rowtype;
begin
  if auth.uid() is null or auth.uid()<>p_user_id then
    return json_build_object('ok',false,'error','Authentication required');
  end if;
  select * into v_booking from bookings where id=p_booking_id;
  if not found or v_booking.user_id<>auth.uid() then
    return json_build_object('ok',false,'error','Booking not found');
  end if;
  v_code := 'CANCEL-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
  insert into promo_codes (code,user_id,discount_value,discount_type,status,
    expires_at,reward_title,reward_points)
  values (v_code,p_user_id,p_refund_value,'fixed','active',
    now()+interval '1 year','Cancellation Credit',0)
  returning id into v_id;
  return json_build_object('ok',true,'code',v_code,'promo_id',v_id,
    'credit_value',p_refund_value,'expires_at',(now()+interval '1 year')::text);
end;
$$;
grant execute on function create_cancellation_credit(uuid,uuid,int) to authenticated;

-- ─── Trigger: validate review on insert ──────────────────────
create or replace function validate_review_insert()
returns trigger language plpgsql as $$
declare v_booking bookings%rowtype;
begin
  if NEW.user_id<>auth.uid() then
    raise exception 'Review must be owned by the authenticated user';
  end if;
  if NEW.booking_id is not null then
    select * into v_booking from bookings where id=NEW.booking_id;
    if not found then raise exception 'Booking not found'; end if;
    if v_booking.user_id<>NEW.user_id then
      raise exception 'Cannot review a booking that is not yours';
    end if;
    if v_booking.status='cancelled' then
      raise exception 'Cannot review a cancelled booking';
    end if;
    if v_booking.payment_status<>'paid' then
      raise exception 'Cannot review an unpaid booking';
    end if;
  end if;
  return NEW;
end;
$$;

drop trigger if exists trg_validate_review_insert on reviews;
create trigger trg_validate_review_insert
  before insert on reviews
  for each row execute function validate_review_insert();

create unique index if not exists uq_reviews_booking_user
  on reviews (booking_id, user_id) where booking_id is not null;

-- ─── Core indexes ─────────────────────────────────────────────
create index if not exists idx_bookings_user_id      on bookings (user_id);
create index if not exists idx_bookings_status       on bookings (status);
create index if not exists idx_bookings_payment      on bookings (payment_status);
create index if not exists idx_bookings_user_payment on bookings (user_id, payment_status);
create index if not exists idx_queue_shop_status     on queue_entries (shop_id, status);
create index if not exists idx_queue_user_id         on queue_entries (user_id);
create index if not exists idx_queue_guest_phone     on queue_entries (guest_phone);
create index if not exists idx_barber_avail_lookup   on barber_availability (barber_id, date_key, slot);
create unique index if not exists uq_barber_avail    on barber_availability (barber_id, date_key, slot);
create unique index if not exists uq_confirmed_booking
  on bookings (shop_id, barber_id, booking_date, booking_time) where status<>'cancelled';
create unique index if not exists uq_paymob_order_id
  on bookings (paymob_order_id) where paymob_order_id is not null;

-- ─── pg_cron: hourly promo expiry ────────────────────────────
do $$
begin
  if exists (select 1 from pg_extension where extname='pg_cron') then
    perform cron.schedule('expire-promo-codes','0 * * * *',
      $cron$update public.promo_codes set status='expired'
             where status='active' and expires_at is not null and expires_at<now();$cron$);
  else
    raise warning 'pg_cron not enabled. Enable it in Supabase Dashboard → Extensions.';
  end if;
end $$;

-- ─── get_all_queue_counts: returns counts for all shops in one call ──────────
-- Called by QueueContext every 30s to populate queue badges.
-- Returns only counts — no personal data exposed.
create or replace function get_all_queue_counts()
returns table(shop_id uuid, waiting_count int) language plpgsql security definer as $$
begin
  return query
    select q.shop_id, count(*)::int as waiting_count
      from queue_entries q
     where q.status in ('waiting','almost','ready')
     group by q.shop_id;
end;
$$;
grant execute on function get_all_queue_counts() to anon, authenticated;
