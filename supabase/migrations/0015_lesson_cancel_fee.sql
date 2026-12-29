-- What a cancelled lesson is charged. Null or 0: no charge. Only cancelled
-- lessons have one; `price` keeps the price of the lesson itself.
alter table lessons
  add column if not exists cancel_fee numeric(10, 2) check (cancel_fee >= 0);
