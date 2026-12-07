-- NEXUS — 0013 COURSES ACROSS DEVICES + "SEND TO MY LAPTOP" (v24.72). Run once in
-- Supabase → SQL Editor. Safe to re-run.
--
-- Both are OPT-IN and owner-only (row-level security: a signed-in student can only
-- ever read or write their own rows). Deleting the account deletes these rows too
-- (on delete cascade from auth.users).
--
--   user_courses  — courses a student chose to sync ("Sync my courses" switch).
--                   Turning the switch off deletes them from here.
--   device_inbox  — photos sent from one of your devices to another. Deleted as soon as
--                   they're opened on the other device, and never kept more than 24 hours.

-- ── courses ────────────────────────────────────────────────────────────────
create table if not exists public.user_courses (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id         text not null,
  data       jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, id),
  constraint user_courses_size check (octet_length(data::text) < 3000000),
  constraint user_courses_id_len check (char_length(id) <= 64)
);
alter table public.user_courses enable row level security;
drop policy if exists user_courses_owner_all on public.user_courses;
create policy user_courses_owner_all on public.user_courses
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- at most 60 synced courses per student
create or replace function public.nexus_user_courses_cap()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.user_courses where user_id = new.user_id) >= 60
     and not exists (select 1 from public.user_courses where user_id = new.user_id and id = new.id) then
    raise exception 'course limit reached (60)';
  end if;
  return new;
end $$;
drop trigger if exists user_courses_cap on public.user_courses;
create trigger user_courses_cap before insert on public.user_courses
  for each row execute function public.nexus_user_courses_cap();

-- ── device inbox (phone → laptop photos) ───────────────────────────────────
create table if not exists public.device_inbox (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  batch       text not null default '',
  name        text not null default 'Photo',
  from_device text not null default '',
  data        text not null,
  constraint device_inbox_size check (char_length(data) < 1500000),
  constraint device_inbox_is_image check (data like 'data:image/%')
);
create index if not exists device_inbox_user_idx on public.device_inbox (user_id, created_at);
alter table public.device_inbox enable row level security;
drop policy if exists device_inbox_owner_all on public.device_inbox;
create policy device_inbox_owner_all on public.device_inbox
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- every new photo first clears anything older than 24 hours (for everyone), and a
-- student can have at most 12 photos waiting
create or replace function public.nexus_device_inbox_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.device_inbox where created_at < now() - interval '24 hours';
  if (select count(*) from public.device_inbox where user_id = new.user_id) >= 12 then
    raise exception 'inbox full (12 photos waiting) — open them on your other device first';
  end if;
  return new;
end $$;
drop trigger if exists device_inbox_guard on public.device_inbox;
create trigger device_inbox_guard before insert on public.device_inbox
  for each row execute function public.nexus_device_inbox_guard();

-- the daily retention job (0011) also sweeps old inbox photos, if it's scheduled
create or replace function public.nexus_purge_device_inbox()
returns void language sql security definer set search_path = public as $$
  delete from public.device_inbox where created_at < now() - interval '24 hours';
$$;
