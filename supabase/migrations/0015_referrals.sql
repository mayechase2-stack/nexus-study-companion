-- ═══════════════════════════════════════════════════════════════════════════
-- 0015 — Invite a friend: $10 off NEXUS Plus Yearly (v24.77)
--
-- How it works:
--   • Every signed-in (non-anonymous) account can get ONE random invite code.
--     The link is https://nexusasc.com/?ref=CODE
--   • A new person who opens that link and signs in is recorded as invited by
--     the code's owner (only if they have never had a subscription).
--   • When that friend becomes a PAYING NEXUS Plus member (their first real
--     payment, i.e. after the free trial), the inviter earns a reward: $10 off
--     one yearly payment. MAXIMUM ONE REWARD PER ACCOUNT, ever ($10 total).
--   • The stripe-webhook function grants the reward and applies it to the
--     inviter's yearly subscription (now, or when they switch to yearly).
--
-- Privacy: stores only the random code and which account invited which
-- (no names, emails, or contacts). Deleting an account deletes its rows.
-- Run in Supabase → SQL Editor. Safe to run twice.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.referral_codes (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  code       text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.referrals (
  invitee_id   uuid primary key references auth.users(id) on delete cascade,
  referrer_id  uuid not null references auth.users(id) on delete cascade,
  created_at   timestamptz not null default now(),
  qualified_at timestamptz            -- set by the webhook when the friend first pays
);
create index if not exists referrals_referrer_idx on public.referrals (referrer_id);

-- One row per account = the $10 cap. applied_at is set once Stripe has the discount.
create table if not exists public.referral_rewards (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  invitee_id uuid references auth.users(id) on delete set null,
  earned_at  timestamptz not null default now(),
  applied_at timestamptz,
  applied_to text                      -- Stripe subscription id it was applied to
);

-- Locked down: no direct reads/writes from the browser. The app uses the two
-- functions below; the webhook uses the service-role key.
alter table public.referral_codes   enable row level security;
alter table public.referrals        enable row level security;
alter table public.referral_rewards enable row level security;

-- ── My invite info (creates my code on first call) ─────────────────────────
drop function if exists public.referral_my_info();
create function public.referral_my_info()
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  c text;
  alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   -- no 0/O/1/I
  i int;
  tries int := 0;
  invited int;
  paid int;
  rw record;
begin
  if uid is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    return json_build_object('error', 'sign_in');
  end if;

  select code into c from referral_codes where user_id = uid;
  while c is null and tries < 8 loop
    tries := tries + 1;
    c := '';
    for i in 1..8 loop
      c := c || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    begin
      insert into referral_codes (user_id, code) values (uid, c);
    exception when unique_violation then
      select code into c from referral_codes where user_id = uid;   -- raced ourselves, or code taken
    end;
  end loop;

  select count(*), count(qualified_at) into invited, paid from referrals where referrer_id = uid;
  select earned_at, applied_at into rw from referral_rewards where user_id = uid;

  return json_build_object(
    'code', c,
    'invited', invited,
    'paid', paid,
    'reward', case when rw.earned_at is null then 'none'
                   when rw.applied_at is null then 'earned'
                   else 'applied' end
  );
end;
$$;

-- ── Claim an invite (called once, right after a new person signs in) ───────
-- Returns: ok | invalid | self | already | not_new | sign_in
drop function if exists public.referral_claim(text);
create function public.referral_claim(p_code text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  ref uuid;
begin
  if uid is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    return 'sign_in';
  end if;
  select user_id into ref from referral_codes where code = upper(trim(coalesce(p_code, '')));
  if ref is null then return 'invalid'; end if;
  if ref = uid then return 'self'; end if;
  if exists (select 1 from referrals where invitee_id = uid) then return 'already'; end if;
  -- Invites are for people who haven't had NEXUS Plus before.
  if exists (select 1 from subscriptions where user_id = uid) then return 'not_new'; end if;
  insert into referrals (invitee_id, referrer_id) values (uid, ref) on conflict do nothing;
  return 'ok';
end;
$$;

revoke all on function public.referral_my_info() from public;
revoke all on function public.referral_claim(text) from public;
grant execute on function public.referral_my_info() to authenticated;
grant execute on function public.referral_claim(text) to authenticated;

-- Verify — should show two rows: referral_claim, referral_my_info
select proname from pg_proc where proname in ('referral_my_info', 'referral_claim') order by proname;
