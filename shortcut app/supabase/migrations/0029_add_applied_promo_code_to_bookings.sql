-- Migration 0029 — Add applied_promo_code column to bookings
-- Required by create_cash_booking_with_benefits (migration 0027).
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS applied_promo_code text DEFAULT null;
