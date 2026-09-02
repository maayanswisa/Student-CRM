-- Tracks the single recurring Google Calendar event mirroring a student's
-- fixed weekly schedule, independent of the individual lesson rows that
-- materialize lazily when a specific week is closed out.
alter table students add column if not exists google_recurring_event_id text;
