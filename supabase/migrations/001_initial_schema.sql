-- =====================================================================
-- FocusMint (EarnTime) — 001 initial schema
-- Tables: users, streaks, tasks, time_transactions
-- Guarantees:
--   * 0 <= wallet_balance_mins <= 180 (CHECK constraint)
--   * every balance mutation goes through SECURITY DEFINER functions that
--     lock the wallet row with SELECT ... FOR UPDATE (atomic, race-free)
--   * Row Level Security: users can only READ their own rows; all writes
--     happen server-side through the service role.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------
do $$ begin
  create type public.task_category as enum ('reading', 'workout', 'focus');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.task_status as enum ('pending', 'passed', 'failed', 'forfeited', 'expired');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.tx_kind as enum ('earn', 'spend', 'refund', 'adjustment');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- users: one row per auth user, holds the time wallet
-- ---------------------------------------------------------------------
create table if not exists public.users (
  id                  uuid primary key references auth.users (id) on delete cascade,
  display_name        text,
  timezone            text not null default 'UTC',
  wallet_balance_mins integer not null default 0
                      constraint wallet_balance_range check (wallet_balance_mins >= 0 and wallet_balance_mins <= 180),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- streaks: consecutive active days + current multiplier
-- ---------------------------------------------------------------------
create table if not exists public.streaks (
  user_id          uuid primary key references public.users (id) on delete cascade,
  current_days     integer not null default 0 check (current_days >= 0),
  longest_days     integer not null default 0 check (longest_days >= 0),
  last_active_date date,
  multiplier       numeric(4, 2) not null default 1.00 check (multiplier >= 1.00 and multiplier <= 2.00),
  updated_at       timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- tasks: every proof-of-effort attempt (reading quiz, workout, focus)
-- ---------------------------------------------------------------------
create table if not exists public.tasks (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references public.users (id) on delete cascade,
  category          public.task_category not null,
  status            public.task_status not null default 'pending',
  base_reward_mins  integer not null check (base_reward_mins >= 0),
  source_multiplier numeric(4, 2) not null default 1.00 check (source_multiplier > 0 and source_multiplier <= 1.00),
  streak_multiplier numeric(4, 2),
  reward_mins       integer check (reward_mins is null or reward_mins >= 0),
  content_hash      text check (content_hash is null or content_hash ~ '^[0-9a-f]{64}$'),
  metadata          jsonb not null default '{}'::jsonb,
  started_at        timestamptz not null default now(),
  completed_at      timestamptz,
  created_at        timestamptz not null default now()
);

create index if not exists tasks_user_created_idx on public.tasks (user_id, created_at desc);
-- A given text (SHA-256 of normalised OCR output) can only ever be rewarded once per user.
create unique index if not exists tasks_reading_hash_once_idx
  on public.tasks (user_id, content_hash)
  where category = 'reading' and status = 'passed' and content_hash is not null;

-- ---------------------------------------------------------------------
-- time_transactions: immutable ledger
-- ---------------------------------------------------------------------
create table if not exists public.time_transactions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.users (id) on delete cascade,
  task_id       uuid references public.tasks (id) on delete set null,
  kind          public.tx_kind not null,
  category      text not null check (category in ('reading', 'workout', 'focus', 'youtube', 'instagram', 'tiktok', 'system')),
  delta_mins    integer not null check (delta_mins <> 0),
  multiplier    numeric(4, 2) not null default 1.00,
  balance_after integer not null check (balance_after >= 0 and balance_after <= 180),
  description   text not null,
  metadata      jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  constraint tx_sign check (
    (kind in ('earn', 'refund') and delta_mins > 0) or
    (kind = 'spend' and delta_mins < 0) or
    (kind = 'adjustment')
  )
);

create index if not exists time_tx_user_created_idx on public.time_transactions (user_id, created_at desc);
create index if not exists time_tx_user_kind_cat_idx on public.time_transactions (user_id, kind, category, created_at desc);

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
alter table public.users             enable row level security;
alter table public.streaks           enable row level security;
alter table public.tasks             enable row level security;
alter table public.time_transactions enable row level security;

drop policy if exists "users: read own" on public.users;
create policy "users: read own" on public.users
  for select to authenticated using (id = auth.uid());

drop policy if exists "users: update own profile" on public.users;
create policy "users: update own profile" on public.users
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "streaks: read own" on public.streaks;
create policy "streaks: read own" on public.streaks
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "tasks: read own" on public.tasks;
create policy "tasks: read own" on public.tasks
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "tx: read own" on public.time_transactions;
create policy "tx: read own" on public.time_transactions
  for select to authenticated using (user_id = auth.uid());

-- Clients may only touch harmless profile columns; balances are server-owned.
revoke insert, update, delete on public.users, public.streaks, public.tasks, public.time_transactions from anon, authenticated;
grant select on public.users, public.streaks, public.tasks, public.time_transactions to authenticated;
grant update (display_name, timezone) on public.users to authenticated;

-- ---------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------
create or replace function public.fm_streak_multiplier(p_days integer)
returns numeric
language sql
immutable
as $$
  select (case
    when p_days >= 30 then 1.50
    when p_days >= 14 then 1.40
    when p_days >= 7  then 1.25
    when p_days >= 3  then 1.10
    else 1.00
  end)::numeric(4, 2);
$$;

create or replace function public.fm_ensure_user(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.users (id) values (p_user) on conflict (id) do nothing;
  insert into public.streaks (user_id) values (p_user) on conflict (user_id) do nothing;
end;
$$;

-- Auto-provision wallet rows for every new auth user.
create or replace function public.fm_handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.fm_ensure_user(new.id);
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_focusmint on auth.users;
create trigger on_auth_user_created_focusmint
  after insert on auth.users
  for each row execute function public.fm_handle_new_auth_user();

-- ---------------------------------------------------------------------
-- fm_earn: credit verified effort. Atomic:
--   1. lock wallet + streak rows (SELECT ... FOR UPDATE)
--   2. roll the streak forward and derive the multiplier
--   3. clamp reward by the per-category daily quota and the 180m wallet cap
--   4. write ledger row + mark the task passed (unique hash index protects replays)
-- ---------------------------------------------------------------------
create or replace function public.fm_earn(
  p_user        uuid,
  p_task        uuid,
  p_category    public.task_category,
  p_base        integer,
  p_source_mult numeric,
  p_daily_cap   integer,
  p_description text,
  p_tz          text default 'UTC',
  p_metadata    jsonb default '{}'::jsonb
)
returns table (credited integer, reward integer, balance integer, streak_days integer, multiplier numeric, capped boolean)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_balance      integer;
  v_streak       public.streaks%rowtype;
  v_today        date := (now() at time zone p_tz)::date;
  v_days         integer;
  v_mult         numeric(4, 2);
  v_reward       integer;
  v_earned_today integer;
  v_credit       integer;
begin
  if p_base < 0 or p_source_mult <= 0 or p_source_mult > 1 then
    raise exception 'invalid reward parameters';
  end if;

  perform public.fm_ensure_user(p_user);

  select u.wallet_balance_mins into v_balance from public.users u where u.id = p_user for update;
  select s.* into v_streak from public.streaks s where s.user_id = p_user for update;

  if v_streak.last_active_date = v_today then
    v_days := greatest(v_streak.current_days, 1);
  elsif v_streak.last_active_date = v_today - 1 then
    v_days := v_streak.current_days + 1;
  else
    v_days := 1;
  end if;

  v_mult   := public.fm_streak_multiplier(v_days);
  v_reward := floor(p_base * p_source_mult * v_mult);

  select coalesce(sum(t.delta_mins), 0) into v_earned_today
    from public.time_transactions t
   where t.user_id = p_user
     and t.kind = 'earn'
     and t.category = p_category::text
     and (t.created_at at time zone p_tz)::date = v_today;

  v_credit := greatest(0, least(v_reward, p_daily_cap - v_earned_today, 180 - v_balance));

  update public.streaks
     set current_days = v_days,
         longest_days = greatest(longest_days, v_days),
         last_active_date = v_today,
         multiplier = v_mult,
         updated_at = now()
   where user_id = p_user;

  if v_credit > 0 then
    update public.users
       set wallet_balance_mins = v_balance + v_credit, updated_at = now()
     where id = p_user;

    insert into public.time_transactions (user_id, task_id, kind, category, delta_mins, multiplier, balance_after, description, metadata)
    values (p_user, p_task, 'earn', p_category::text, v_credit, v_mult, v_balance + v_credit, p_description, p_metadata);
  end if;

  if p_task is not null then
    update public.tasks
       set status = 'passed', streak_multiplier = v_mult, reward_mins = v_credit, completed_at = now()
     where id = p_task and user_id = p_user;
  end if;

  return query select v_credit, v_reward, v_balance + v_credit, v_days, v_mult, (v_credit < v_reward);
end;
$$;

-- ---------------------------------------------------------------------
-- fm_spend: reserve minutes for a spend session (never below zero).
-- ---------------------------------------------------------------------
create or replace function public.fm_spend(
  p_user        uuid,
  p_mins        integer,
  p_category    text,
  p_description text,
  p_metadata    jsonb default '{}'::jsonb
)
returns table (debited integer, balance integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_balance integer;
  v_debit   integer;
begin
  if p_mins <= 0 then raise exception 'p_mins must be positive'; end if;
  perform public.fm_ensure_user(p_user);

  select u.wallet_balance_mins into v_balance from public.users u where u.id = p_user for update;
  v_debit := least(p_mins, v_balance);

  if v_debit > 0 then
    update public.users set wallet_balance_mins = v_balance - v_debit, updated_at = now() where id = p_user;
    insert into public.time_transactions (user_id, kind, category, delta_mins, multiplier, balance_after, description, metadata)
    values (p_user, 'spend', p_category, -v_debit, 1.00, v_balance - v_debit, p_description, p_metadata);
  end if;

  return query select v_debit, v_balance - v_debit;
end;
$$;

-- ---------------------------------------------------------------------
-- fm_refund: return unused whole minutes from a spend session (never above 180).
-- ---------------------------------------------------------------------
create or replace function public.fm_refund(
  p_user        uuid,
  p_mins        integer,
  p_category    text,
  p_description text,
  p_metadata    jsonb default '{}'::jsonb
)
returns table (credited integer, balance integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_balance integer;
  v_credit  integer;
begin
  if p_mins < 0 then raise exception 'p_mins must be non-negative'; end if;
  perform public.fm_ensure_user(p_user);

  select u.wallet_balance_mins into v_balance from public.users u where u.id = p_user for update;
  v_credit := least(p_mins, 180 - v_balance);

  if v_credit > 0 then
    update public.users set wallet_balance_mins = v_balance + v_credit, updated_at = now() where id = p_user;
    insert into public.time_transactions (user_id, kind, category, delta_mins, multiplier, balance_after, description, metadata)
    values (p_user, 'refund', p_category, v_credit, 1.00, v_balance + v_credit, p_description, p_metadata);
  end if;

  return query select v_credit, v_balance + v_credit;
end;
$$;

-- Balance-mutating functions are callable by the server (service role) only.
revoke execute on function public.fm_ensure_user(uuid) from public, anon, authenticated;
revoke execute on function public.fm_earn(uuid, uuid, public.task_category, integer, numeric, integer, text, text, jsonb) from public, anon, authenticated;
revoke execute on function public.fm_spend(uuid, integer, text, text, jsonb) from public, anon, authenticated;
revoke execute on function public.fm_refund(uuid, integer, text, text, jsonb) from public, anon, authenticated;

grant execute on function public.fm_ensure_user(uuid) to service_role;
grant execute on function public.fm_earn(uuid, uuid, public.task_category, integer, numeric, integer, text, text, jsonb) to service_role;
grant execute on function public.fm_spend(uuid, integer, text, text, jsonb) to service_role;
grant execute on function public.fm_refund(uuid, integer, text, text, jsonb) to service_role;
