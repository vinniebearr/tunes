-- Tunes: cloud sync table (metadata only — playlists, likes, settings; never audio).
-- Run this once in your Supabase project: Dashboard → SQL Editor → New query → paste → Run.

create table if not exists public.user_data (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  data       jsonb not null,
  updated_at timestamptz not null default now()
);

-- Expose the table to the Data API for signed-in users only (needed when the project
-- was created without "Grant API access to new tables automatically").
revoke all on public.user_data from anon;
grant select, insert, update, delete on public.user_data to authenticated;

-- Row-level security: every user can only ever see and change their own row.
alter table public.user_data enable row level security;

drop policy if exists "own row: select" on public.user_data;
drop policy if exists "own row: insert" on public.user_data;
drop policy if exists "own row: update" on public.user_data;
drop policy if exists "own row: delete" on public.user_data;

create policy "own row: select" on public.user_data
  for select using (auth.uid() = user_id);
create policy "own row: insert" on public.user_data
  for insert with check (auth.uid() = user_id);
create policy "own row: update" on public.user_data
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own row: delete" on public.user_data
  for delete using (auth.uid() = user_id);
