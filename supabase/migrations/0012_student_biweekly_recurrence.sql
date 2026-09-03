-- Lets a student's weekly slot recur once every two weeks instead of every
-- week. biweekly_anchor_date marks a real occurrence date (any date within
-- the first "on" week) that the every-other-week cadence is measured from.
alter table students
  add column if not exists is_biweekly boolean not null default false,
  add column if not exists biweekly_anchor_date date;
