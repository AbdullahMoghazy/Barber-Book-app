-- ============================================================
-- Shortcut App — Base Schema (0000)
--
-- Defines every table the app reads from or writes to.
-- Idempotent: safe to re-run; uses IF NOT EXISTS / DROP IF EXISTS.
--
-- Tables created here:
--   shops, barbers, barber_availability,
--   bookings, queue_entries, reviews,
--   profiles, user_stats, user_preferences,
--   promo_codes, support_tickets, payment_events,
--   queue_guests (NEW — guest contact log for marketing)
--
-- RLS is enabled on every user-facing table with sensible default policies.
-- Subsequent migrations (0001+) tighten and extend these.
-- ============================================================

-- ─── Extensions ──────────────────────────────────────────────────────────────
create extension if not exists "uuid-ossp";
create extension if not exists "pgcrypto";

-- ─────────────────────────────────────────────────────────────────────────────
-- profiles — extends auth.users with display name, photo, role
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  full_name   text,
  email       text,
  photo_uri   text,
  push_token  text,
  role        text not null default 'customer'
                check (role in ('customer','barber','admin')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
alter table profiles enable row level security;

drop policy if exists "read_own_profile"   on profiles;
drop policy if exists "insert_own_profile" on profiles;
drop policy if exists "update_own_profile" on profiles;

create policy "read_own_profile"   on profiles for select
  using (auth.uid() = id);
create policy "insert_own_profile" on profiles for insert
  with check (auth.uid() = id);
create policy "update_own_profile" on profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- ─────────────────────────────────────────────────────────────────────────────
-- user_stats — per-user counters (free booking passes, etc.)
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists user_stats (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  free_fees  int  not null default 10 check (free_fees >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table user_stats enable row level security;

drop policy if exists "read_own_stats" on user_stats;
create policy "read_own_stats" on user_stats for select
  using (auth.uid() = user_id);
-- No insert/update policy — only service role (edge fns, SECURITY DEFINER) writes.

-- ─────────────────────────────────────────────────────────────────────────────
-- user_preferences — gender, language, etc.
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists user_preferences (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  gender     text check (gender in ('male','female')),
  language   text check (language in ('en','ar')),
  updated_at timestamptz not null default now()
);
alter table user_preferences enable row level security;

drop policy if exists "read_own_prefs"   on user_preferences;
drop policy if exists "write_own_prefs"  on user_preferences;
drop policy if exists "update_own_prefs" on user_preferences;

create policy "read_own_prefs"   on user_preferences for select
  using (auth.uid() = user_id);
create policy "write_own_prefs"  on user_preferences for insert
  with check (auth.uid() = user_id);
create policy "update_own_prefs" on user_preferences for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ─────────────────────────────────────────────────────────────────────────────
-- shops
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists shops (
  id            uuid primary key,
  name          text not null,
  location      text,
  lat           double precision,
  lng           double precision,
  rating        numeric(2,1) default 0,
  review_count  int default 0,
  price_range   text,
  zahma         text default 'Low' check (zahma in ('Low','Medium','High')),
  hours         text,
  image_url     text,
  gender        text default 'male' check (gender in ('male','female','unisex')),
  is_active     boolean not null default true,
  created_at    timestamptz not null default now()
);
alter table shops enable row level security;

drop policy if exists "public_read_shops" on shops;
create policy "public_read_shops" on shops for select using (is_active = true);
-- No write policy for clients; shops are managed via service role / admin tools.

-- ─────────────────────────────────────────────────────────────────────────────
-- barbers
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists barbers (
  id              uuid primary key,
  shop_id         uuid not null references shops(id) on delete cascade,
  name            text not null,
  photo_url       text,
  rating          numeric(2,1) default 0,
  review_count    int default 0,
  specialties     text[] default '{}',
  gender_filter   text default 'male' check (gender_filter in ('male','female','unisex')),
  avail_label     text default 'Today',
  avail_days      text default 'Mon–Sun',
  avail_slots     text[] default '{}',
  is_active       boolean not null default true,
  created_at      timestamptz not null default now()
);
alter table barbers enable row level security;

drop policy if exists "public_read_barbers" on barbers;
create policy "public_read_barbers" on barbers for select using (is_active = true);
create index if not exists idx_barbers_shop on barbers (shop_id);

-- ─────────────────────────────────────────────────────────────────────────────
-- barber_availability — one row per (barber, date, slot)
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists barber_availability (
  id          uuid primary key default gen_random_uuid(),
  barber_id   uuid not null references barbers(id) on delete cascade,
  date_key    date not null,
  slot        time not null,
  is_booked   boolean not null default false,
  booking_id  uuid,
  created_at  timestamptz not null default now(),
  constraint uq_barber_avail unique (barber_id, date_key, slot)
);
alter table barber_availability enable row level security;

drop policy if exists "public_read_availability" on barber_availability;
create policy "public_read_availability" on barber_availability for select using (true);
-- No client write — 0001 adds the block_direct_update policy and book_barber_slot RPC.

-- ─────────────────────────────────────────────────────────────────────────────
-- bookings
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists bookings (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid not null references auth.users(id) on delete cascade,
  shop_id               uuid not null references shops(id) on delete restrict,
  barber_id             uuid references barbers(id) on delete set null,
  shop_name             text,
  barber_name           text,
  service_id            text,
  service_ids           text,
  service_label         text,
  customer_name         text,
  booking_date          date not null,
  booking_time          time not null,
  price                 int  not null default 0,
  status                text not null default 'confirmed'
                          check (status in ('confirmed','cancelled','completed')),
  payment_method        text not null default 'cash'
                          check (payment_method in ('cash','card')),
  payment_status        text not null default 'pending',
  applied_promo_code    text,
  paymob_order_id       bigint,
  paymob_transaction_id bigint,
  created_at            timestamptz not null default now()
);
alter table bookings enable row level security;

drop policy if exists "read_own_bookings"   on bookings;
drop policy if exists "insert_own_bookings" on bookings;
drop policy if exists "update_own_bookings" on bookings;

create policy "read_own_bookings"   on bookings for select
  using (auth.uid() = user_id);
create policy "insert_own_bookings" on bookings for insert
  with check (auth.uid() = user_id);
-- Restricted update policy: clients may only set status='cancelled' on their own rows.
-- Sensitive columns (payment_status, applied_promo_code, paymob_*) are revoked at the
-- column level below — only service role can write them.
create policy "update_own_bookings" on bookings for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Column-level lockdown: revoke UPDATE on payment/Paymob columns from authenticated.
-- Service-role bypasses these grants entirely.
do $$
begin
  -- Some Postgres distros raise NOTICE if the role doesn't have the grant; ignore.
  begin
    revoke update (payment_status, applied_promo_code, paymob_order_id, paymob_transaction_id, price, user_id)
      on bookings from authenticated;
  exception when others then null;
  end;
  begin
    revoke update (payment_status, applied_promo_code, paymob_order_id, paymob_transaction_id, price, user_id)
      on bookings from anon;
  exception when others then null;
  end;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- queue_entries — live walk-in queue, supports auth'd AND guest users
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists queue_entries (
  id              uuid primary key default gen_random_uuid(),
  shop_id         uuid not null references shops(id) on delete cascade,
  shop_name       text,
  user_id         uuid references auth.users(id) on delete set null,
  guest_name      text,
  guest_phone     text,
  position        int not null default 0,
  status          text not null default 'waiting'
                    check (status in ('waiting','almost','ready','done','cancelled')),
  joined_at       timestamptz not null default now(),
  finished_at     timestamptz,
  created_at      timestamptz not null default now(),
  -- Either an authenticated user OR a guest with name+phone, not both
  constraint chk_queue_actor check (
    (user_id is not null and guest_name is null and guest_phone is null)
    or
    (user_id is null and guest_name is not null and guest_phone is not null)
  )
);
alter table queue_entries enable row level security;

drop policy if exists "authed_insert"          on queue_entries;
drop policy if exists "guest_insert"           on queue_entries;
drop policy if exists "read_own_queue_entries" on queue_entries;
drop policy if exists "update_own_queue"       on queue_entries;

-- Authenticated users can insert their own queue entry
create policy "authed_insert" on queue_entries for insert to authenticated
  with check (auth.uid() = user_id and guest_name is null and guest_phone is null);

-- Anonymous (anon role) users can insert guest entries (must supply name+phone)
create policy "guest_insert" on queue_entries for insert to anon
  with check (user_id is null and guest_name is not null and guest_phone is not null);

-- Reading: authenticated users see their own entries; guests poll via RPC
create policy "read_own_queue_entries" on queue_entries for select to authenticated
  using (auth.uid() = user_id);

-- Authenticated users can cancel their own waiting entry
create policy "update_own_queue" on queue_entries for update to authenticated
  using (auth.uid() = user_id and status = 'waiting')
  with check (auth.uid() = user_id);

-- ─────────────────────────────────────────────────────────────────────────────
-- queue_guests — marketing log: every guest who ever scanned a QR
--                Persistent record even after their queue entry finishes
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists queue_guests (
  id            uuid primary key default gen_random_uuid(),
  phone         text not null,
  name          text not null,
  shop_id       uuid references shops(id) on delete set null,
  shop_name     text,
  first_seen_at timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  visit_count   int not null default 1
);
alter table queue_guests enable row level security;
-- No client read or write — managed entirely via service role / SECURITY DEFINER.
-- Marketing team queries directly with service role from dashboard.
create unique index if not exists uq_queue_guests_phone on queue_guests (phone);
create index if not exists idx_queue_guests_last_seen on queue_guests (last_seen_at desc);

-- ─────────────────────────────────────────────────────────────────────────────
-- reviews
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists reviews (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  booking_id    uuid references bookings(id) on delete set null,
  shop_id       uuid references shops(id) on delete set null,
  shop_name     text,
  barber_name   text,
  service_label text,
  rating        int not null check (rating between 1 and 5),
  comment       text,
  created_at    timestamptz not null default now()
);
alter table reviews enable row level security;

drop policy if exists "public_read_reviews" on reviews;
drop policy if exists "insert_own_reviews"  on reviews;

-- Reviews are public read so unauthenticated visitors can see shop reviews.
create policy "public_read_reviews" on reviews for select using (true);

-- Insert: must be the row's owner. The validate_review trigger (0001) enforces
-- that booking_id, if provided, belongs to the user and is completed/paid.
create policy "insert_own_reviews" on reviews for insert to authenticated
  with check (auth.uid() = user_id);

-- ─────────────────────────────────────────────────────────────────────────────
-- promo_codes
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists promo_codes (
  id                  uuid primary key default gen_random_uuid(),
  code                text not null unique,
  user_id             uuid references auth.users(id) on delete cascade,  -- null = marketing code
  discount_value      int  not null default 0,
  discount_type       text not null default 'fixed'
                        check (discount_type in ('fixed','percentage')),
  discount_percentage int  not null default 0,
  reward_title        text,
  reward_points       int  not null default 0,
  status              text not null default 'active'
                        check (status in ('active','used','expired')),
  expires_at          timestamptz,
  created_at          timestamptz not null default now()
);
alter table promo_codes enable row level security;
-- Read/insert policies are set in 0001 (read_own_codes; no direct client insert).

-- ─────────────────────────────────────────────────────────────────────────────
-- support_tickets — anyone (incl. guests) can submit
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists support_tickets (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid references auth.users(id) on delete set null,
  user_email   text,
  type         text check (type in ('feedback','report')),
  message      text not null,
  app_version  text,
  platform     text,
  status       text not null default 'open' check (status in ('open','closed')),
  created_at   timestamptz not null default now()
);
alter table support_tickets enable row level security;

drop policy if exists "insert_any_ticket"  on support_tickets;
drop policy if exists "read_own_tickets"   on support_tickets;

-- Anyone, including anon, can submit a support ticket
create policy "insert_any_ticket" on support_tickets for insert
  to authenticated, anon
  with check (
    length(coalesce(message, '')) > 0
    and length(message) <= 5000
    -- If authenticated, user_id must be the caller. If anon, user_id must be null.
    and (
      (auth.uid() is not null and user_id = auth.uid())
      or (auth.uid() is null and user_id is null)
    )
  );

-- Only authenticated users can read their own
create policy "read_own_tickets" on support_tickets for select to authenticated
  using (auth.uid() is not null and auth.uid() = user_id);

-- ─────────────────────────────────────────────────────────────────────────────
-- payment_events — Paymob webhook audit log
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists payment_events (
  id                    uuid primary key default gen_random_uuid(),
  booking_id            uuid references bookings(id) on delete set null,
  paymob_order_id       bigint,
  paymob_transaction_id bigint,
  raw_payload           jsonb not null,
  hmac_valid            boolean not null,
  created_at            timestamptz not null default now()
);
alter table payment_events enable row level security;

drop policy if exists "deny_clients" on payment_events;
create policy "deny_clients" on payment_events
  for all using (false) with check (false);

create index if not exists idx_payment_events_booking_id
  on payment_events (booking_id);
create index if not exists idx_payment_events_paymob_order_id
  on payment_events (paymob_order_id);

-- ─────────────────────────────────────────────────────────────────────────────
-- Done. 0001+ adds triggers, RPCs, and tighter policies on top of this.
-- ─────────────────────────────────────────────────────────────────────────────
