-- ============================================================
-- Migration 0004 — Review constraints + support_tickets fix
-- ============================================================

-- Ensure reviews rating is in range (belt+suspenders on top of 0000 check).
alter table reviews drop constraint if exists chk_reviews_rating;
alter table reviews add constraint chk_reviews_rating check (rating between 1 and 5);

-- Ensure support ticket messages aren't empty / too large.
alter table support_tickets drop constraint if exists chk_ticket_message;
alter table support_tickets add constraint chk_ticket_message
  check (length(message) > 0 and length(message) <= 5000);
