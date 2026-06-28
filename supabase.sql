-- ============================================================
-- JobReady AI — Supabase Database Setup
-- Run this entire file in Supabase SQL Editor
-- Dashboard → SQL Editor → New Query → Paste → Run
-- ============================================================


-- ── 1. PROFILES ─────────────────────────────────────────────
-- Auto-created on user signup via trigger below

create table if not exists profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  full_name     text,
  email         text,
  plan          text not null default 'free',  -- 'free' | 'pro'
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- Index for fast lookups
create index if not exists profiles_email_idx on profiles(email);

-- RLS
alter table profiles enable row level security;

create policy "Users can view own profile"
  on profiles for select
  using (auth.uid() = id);

create policy "Users can update own profile"
  on profiles for update
  using (auth.uid() = id);

create policy "Users can insert own profile"
  on profiles for insert
  with check (auth.uid() = id);


-- ── 2. SUBSCRIPTIONS ────────────────────────────────────────

create table if not exists subscriptions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  plan          text not null,                -- 'pro_monthly' | 'lifetime'
  amount        integer,                      -- in paise (₹99 = 9900)
  payment_id    text,                         -- Razorpay payment ID
  order_id      text,                         -- Razorpay order ID
  started_at    timestamptz not null default now(),
  expires_at    timestamptz,                  -- null = lifetime
  created_at    timestamptz not null default now()
);

-- Index for fast user subscription lookups
create index if not exists subscriptions_user_id_idx on subscriptions(user_id);
create index if not exists subscriptions_payment_id_idx on subscriptions(payment_id);

-- RLS
alter table subscriptions enable row level security;

create policy "Users can view own subscriptions"
  on subscriptions for select
  using (auth.uid() = user_id);

-- Only service role can insert/update (via Netlify functions)
-- No insert/update policy for anon/authenticated users


-- ── 3. USAGE LOGS ────────────────────────────────────────────

create table if not exists usage_logs (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  tool          text not null,                -- 'ats_scorer' | 'resume_builder' | 'interview_coach'
  date          date not null default (current_date at time zone 'Asia/Kolkata'),
  created_at    timestamptz not null default now()
);

-- Index for fast daily count queries
create index if not exists usage_logs_user_tool_date_idx
  on usage_logs(user_id, tool, date);

-- RLS
alter table usage_logs enable row level security;

create policy "Users can view own usage"
  on usage_logs for select
  using (auth.uid() = user_id);

create policy "Users can insert own usage"
  on usage_logs for insert
  with check (auth.uid() = user_id);


-- ── 4. HELPER FUNCTIONS ─────────────────────────────────────

-- Get daily usage count for a user and tool (IST timezone)
create or replace function get_daily_usage(p_user_id uuid, p_tool text)
returns integer
language sql
security definer
as $$
  select count(*)::integer
  from usage_logs
  where user_id = p_user_id
    and tool = p_tool
    and date = (now() at time zone 'Asia/Kolkata')::date;
$$;

-- Check if user has active pro subscription
create or replace function is_pro_user(p_user_id uuid)
returns boolean
language sql
security definer
as $$
  select exists (
    select 1 from subscriptions
    where user_id = p_user_id
      and (
        expires_at is null                    -- lifetime
        or expires_at > now()                 -- active monthly
      )
  );
$$;


-- ── 5. AUTO-CREATE PROFILE ON SIGNUP ────────────────────────

create or replace function handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, email, plan)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    new.email,
    'free'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- Drop trigger if exists, then recreate
drop trigger if exists on_auth_user_created on auth.users;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure handle_new_user();


-- ── 6. AUTO-UPDATE updated_at ───────────────────────────────

create or replace function update_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_updated_at on profiles;

create trigger profiles_updated_at
  before update on profiles
  for each row execute procedure update_updated_at();


-- ── 7. SERVICE ROLE POLICIES ────────────────────────────────
-- These allow Netlify functions (using service role key) to
-- write subscriptions and update profiles after payment

create policy "Service role can manage subscriptions"
  on subscriptions for all
  using (true)
  with check (true);

-- Note: service_role bypasses RLS by default in Supabase
-- The above is belt-and-suspenders for explicit access


-- ── 8. VERIFY SETUP ─────────────────────────────────────────
-- Run these queries to confirm everything is working:

-- select * from profiles limit 5;
-- select * from subscriptions limit 5;
-- select * from usage_logs limit 5;
-- select get_daily_usage('your-user-uuid-here', 'ats_scorer');
-- select is_pro_user('your-user-uuid-here');


-- ── 9. FUTURE TABLES (DO NOT CREATE YET) ────────────────────
-- These are designed for Phase 2 — just leave as comments

-- referrals (for referral system)
-- create table referrals (
--   id            uuid primary key default gen_random_uuid(),
--   referrer_id   uuid references auth.users(id),
--   referred_id   uuid references auth.users(id),
--   bonus_credited boolean default false,
--   created_at    timestamptz default now()
-- );

-- interview_sessions (for AI Interview Coach)
-- create table interview_sessions (
--   id            uuid primary key default gen_random_uuid(),
--   user_id       uuid references auth.users(id),
--   job_title     text,
--   overall_score integer,
--   transcript    jsonb,
--   created_at    timestamptz default now()
-- );

-- ============================================================
-- DONE! Your JobReady AI database is ready.
-- ============================================================
