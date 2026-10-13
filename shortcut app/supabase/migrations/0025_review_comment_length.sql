-- FIX 5.1: DB-level cap on review comment length (safety net for direct API calls).
-- ReviewScreen already enforces maxLength={500} client-side.
alter table reviews
  drop constraint if exists chk_review_comment_length,
  add constraint chk_review_comment_length
    check (comment is null or length(comment) <= 1000);
