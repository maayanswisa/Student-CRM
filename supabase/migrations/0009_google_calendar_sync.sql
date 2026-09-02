-- Per-teacher Google Calendar connection (one-way sync: lessons -> Google).
create table if not exists google_calendar_connections (
  teacher_id uuid primary key references auth.users(id) on delete cascade,
  access_token text not null,
  refresh_token text not null,
  token_expires_at timestamptz not null,
  google_email text,
  created_at timestamptz not null default now()
);

alter table google_calendar_connections enable row level security;

drop policy if exists "Teachers manage their own google connection" on google_calendar_connections;
create policy "Teachers manage their own google connection"
  on google_calendar_connections for all
  using (teacher_id = auth.uid())
  with check (teacher_id = auth.uid());

alter table google_calendar_connections alter column teacher_id set default auth.uid();

-- Tables created via the SQL Editor don't auto-grant table privileges the
-- way Table Editor-created ones do (see 0002_grants.sql) - RLS alone isn't
-- enough, `authenticated` needs the base grant too.
grant select, insert, update, delete on public.google_calendar_connections to authenticated;

-- Tracks the matching Google Calendar event so lessons can be updated/removed
-- there when they change on the site.
alter table lessons add column if not exists google_event_id text;
