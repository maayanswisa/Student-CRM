-- Per-teacher SUMIT connection. The key can issue legal documents, so it is
-- readable by the server only (service_role), never by a signed-in browser.
create table if not exists sumit_connections (
  teacher_id uuid primary key references auth.users(id) on delete cascade,
  company_id bigint not null,
  api_key text not null,
  created_at timestamptz not null default now()
);
alter table sumit_connections enable row level security;
revoke all on public.sumit_connections from anon, authenticated;
grant select, insert, update, delete on public.sumit_connections to service_role;

-- One row per receipt. It is created as 'pending' and tied to its lessons
-- before SUMIT is called, so a lesson can never be sent twice: SUMIT itself
-- does not prevent duplicates. A row that stays 'pending' means the answer
-- never arrived and the teacher has to check in SUMIT.
create table if not exists receipts (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  teacher_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'issued', 'cancelled')),
  amount numeric,
  document_id bigint,
  document_number bigint,
  document_url text
);
create index if not exists receipts_teacher_id_idx on receipts (teacher_id);
alter table receipts enable row level security;
drop policy if exists "Teachers manage their own receipts" on receipts;
create policy "Teachers manage their own receipts"
  on receipts for all
  using (teacher_id = auth.uid())
  with check (teacher_id = auth.uid());
revoke all on public.receipts from anon;
grant select, insert, update, delete on public.receipts to authenticated;
grant select, insert, update, delete on public.receipts to service_role;

alter table lessons
  add column if not exists receipt_id uuid references receipts(id) on delete set null;
create index if not exists lessons_receipt_id_idx on lessons (receipt_id);
