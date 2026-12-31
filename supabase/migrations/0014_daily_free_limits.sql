-- ═══════════════════════════════════════════════════════════════════════════
-- NEXUS — 0014 DAILY FREE LIMITS  (2026-12-24)
-- The one-plan pricing promises: Free = every tool with a DAILY limit on AI
-- answers; NEXUS Plus = no daily limit. Until now the server only counted per
-- month (1,500 free vs 6,000 paid), so Free was effectively unlimited.
--
-- This adds a per-user, per-day counter and one function the `ai` Edge Function
-- calls for FREE accounts only. It does nothing until the ai function's
-- PAID_LAUNCH secret is set to true, so the free beta stays unlimited.
-- The day rolls over at midnight US Central time (NEXUS is Tennessee-based).
--
-- Run once in Supabase → SQL Editor. Safe to re-run. Changes no existing data.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.ai_free_daily (
  user_id  uuid not null references auth.users(id) on delete cascade,
  day      date not null,
  requests int  not null default 0,   -- every AI call that day
  vision   int  not null default 0,   -- calls that included a picture (Live Vision, photo scans)
  primary key (user_id, day)
);
alter table public.ai_free_daily enable row level security;
-- Users may READ their own counts (for a "N left today" display); nobody writes
-- through the anon key. The function below is SECURITY DEFINER.
drop policy if exists ai_free_daily_owner_sel on public.ai_free_daily;
create policy ai_free_daily_owner_sel on public.ai_free_daily for select using (auth.uid() = user_id);

drop function if exists public.ai_daily_gate(int, int, boolean);
create function public.ai_daily_gate(
  p_day_limit    int,       -- max AI calls per day (-1 = no limit)
  p_vision_limit int,       -- max picture calls per day (-1 = no limit)
  p_is_vision    boolean    -- does THIS call include a picture?
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();                                  -- a caller can only ever gate THEMSELVES
  d   date := (now() at time zone 'America/Chicago')::date;
  req int;
  vis int;
begin
  if uid is null then
    return jsonb_build_object('allowed', false, 'reason', 'no_auth');
  end if;

  select coalesce(requests, 0), coalesce(vision, 0) into req, vis
  from ai_free_daily where user_id = uid and day = d;
  req := coalesce(req, 0); vis := coalesce(vis, 0);

  if p_day_limit >= 0 and req >= p_day_limit then
    return jsonb_build_object('allowed', false, 'reason', 'day_limit', 'day', req, 'vision', vis);
  end if;
  if p_is_vision and p_vision_limit >= 0 and vis >= p_vision_limit then
    return jsonb_build_object('allowed', false, 'reason', 'day_vision_limit', 'day', req, 'vision', vis);
  end if;

  insert into ai_free_daily (user_id, day, requests, vision)
  values (uid, d, 1, case when p_is_vision then 1 else 0 end)
  on conflict (user_id, day) do update
    set requests = ai_free_daily.requests + 1,
        vision   = ai_free_daily.vision + case when p_is_vision then 1 else 0 end;

  -- Old days are only needed briefly; prune now and then (about 1 call in 200).
  if random() < 0.005 then
    delete from ai_free_daily where day < d - 40;
  end if;

  return jsonb_build_object('allowed', true, 'day', req + 1, 'vision', vis + case when p_is_vision then 1 else 0 end);
end;
$$;

revoke all on function public.ai_daily_gate(int, int, boolean) from public;
grant execute on function public.ai_daily_gate(int, int, boolean) to authenticated;

-- Verify — should show one row: ai_daily_gate | p_day_limit integer, p_vision_limit integer, p_is_vision boolean
select proname, pg_get_function_arguments(oid) as args
from pg_proc where proname = 'ai_daily_gate';
