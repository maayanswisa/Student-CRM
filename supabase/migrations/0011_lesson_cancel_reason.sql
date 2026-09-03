-- Track why a lesson was cancelled, shown alongside the existing
-- cancelled_in_time / cancelled_late billing status.
alter table lessons
  add column if not exists cancel_reason text
  check (cancel_reason in ('holiday', 'sick', 'no_reason', 'cancelled_in_advance', 'rescheduled'));
