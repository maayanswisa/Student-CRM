-- Where a payment receipt is sent. Optional: a student without one can still
-- be marked as paid.
alter table students
  add column if not exists parent_email text;
