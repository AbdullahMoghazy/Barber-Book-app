-- Migration 0019 — Explicit DELETE lockdown
-- Adds explicit deny policies for client DELETE on tables that must never be
-- hard-deleted by customers. Service role is unaffected (bypasses RLS).

drop policy if exists "no_client_delete_bookings" on bookings;
create policy "no_client_delete_bookings" on bookings for delete using (false);

drop policy if exists "no_client_delete_profiles" on profiles;
create policy "no_client_delete_profiles" on profiles for delete using (false);

drop policy if exists "no_client_delete_promo_codes" on promo_codes;
create policy "no_client_delete_promo_codes" on promo_codes for delete using (false);

drop policy if exists "no_client_delete_reviews" on reviews;
create policy "no_client_delete_reviews" on reviews for delete using (false);
