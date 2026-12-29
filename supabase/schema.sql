-- ============================================================================
-- TradeEdge — Supabase schema
-- Run this in the Supabase dashboard → SQL Editor → New query → Run.
-- Safe to re-run: it uses "if not exists" / "drop policy if exists".
-- ============================================================================

-- Each entity is stored as one row: a client-generated text id, the owner's
-- user_id, and the full object as jsonb. RLS scopes every row to its owner.

create extension if not exists "pgcrypto";

-- ── helper: generic owned table ────────────────────────────────────────────
create table if not exists public.accounts (
  id          text primary key,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  data        jsonb not null,
  updated_at  timestamptz not null default now()
);

create table if not exists public.trades (
  id          text primary key,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  data        jsonb not null,
  updated_at  timestamptz not null default now()
);

create table if not exists public.strategies (
  id          text primary key,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  data        jsonb not null,
  updated_at  timestamptz not null default now()
);

create table if not exists public.missed_trades (
  id          text primary key,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  data        jsonb not null,
  updated_at  timestamptz not null default now()
);

create table if not exists public.day_reviews (
  id          text primary key,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  data        jsonb not null,
  updated_at  timestamptz not null default now()
);

create table if not exists public.profiles (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  custom_tags  text[] not null default '{}',
  profile      jsonb not null default '{}'::jsonb
);

-- indexes for per-user reads
create index if not exists accounts_user_idx       on public.accounts(user_id);
create index if not exists trades_user_idx         on public.trades(user_id);
create index if not exists strategies_user_idx     on public.strategies(user_id);
create index if not exists missed_trades_user_idx  on public.missed_trades(user_id);
create index if not exists day_reviews_user_idx    on public.day_reviews(user_id);

-- ── Row Level Security ─────────────────────────────────────────────────────
alter table public.accounts       enable row level security;
alter table public.trades         enable row level security;
alter table public.strategies     enable row level security;
alter table public.missed_trades  enable row level security;
alter table public.day_reviews    enable row level security;
alter table public.profiles       enable row level security;

do $$
declare t text;
begin
  foreach t in array array['accounts','trades','strategies','missed_trades','day_reviews']
  loop
    execute format('drop policy if exists "owner_all" on public.%I;', t);
    execute format(
      'create policy "owner_all" on public.%I
         for all
         using (auth.uid() = user_id)
         with check (auth.uid() = user_id);', t);
  end loop;
end$$;

drop policy if exists "owner_profile" on public.profiles;
create policy "owner_profile" on public.profiles
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ── Storage: screenshots bucket (private, per-user folders) ─────────────────
insert into storage.buckets (id, name, public)
values ('screenshots', 'screenshots', false)
on conflict (id) do nothing;

-- Each user can only touch objects under a folder named after their uid:
--   screenshots/<auth.uid()>/<imageId>.jpg
drop policy if exists "screenshots_read"   on storage.objects;
drop policy if exists "screenshots_write"  on storage.objects;
drop policy if exists "screenshots_update" on storage.objects;
drop policy if exists "screenshots_delete" on storage.objects;

create policy "screenshots_read" on storage.objects
  for select using (
    bucket_id = 'screenshots' and (storage.foldername(name))[1] = auth.uid()::text
  );
create policy "screenshots_write" on storage.objects
  for insert with check (
    bucket_id = 'screenshots' and (storage.foldername(name))[1] = auth.uid()::text
  );
create policy "screenshots_update" on storage.objects
  for update using (
    bucket_id = 'screenshots' and (storage.foldername(name))[1] = auth.uid()::text
  );
create policy "screenshots_delete" on storage.objects
  for delete using (
    bucket_id = 'screenshots' and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Done.

-- Added later: profile column for existing installs (safe to re-run).
alter table public.profiles add column if not exists profile jsonb not null default '{}'::jsonb;
-- Mentor sharing: read-only links. Safe to re-run.
create table if not exists public.shares (
  token       text primary key,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  label       text,
  account_id  text,                      -- null = all accounts
  hide_money  boolean not null default true,
  expires_at  timestamptz,
  revoked     boolean not null default false,
  created_at  timestamptz not null default now()
);
create index if not exists shares_user_idx on public.shares(user_id);
alter table public.shares enable row level security;
drop policy if exists "owner_all" on public.shares;
create policy "owner_all" on public.shares
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
-- No anon policy on purpose: the public page reads through /api/share/[token]
-- with the server-only service-role key, after validating the token.
-- One-click MT5 connect: each linked account gets a private token baked into its EA file.
-- The EA sends only the token; the server looks up the owner + account from it.
-- Safe to re-run.
create table if not exists public.mt5_links (
  token       text primary key,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  account_id  text not null,
  revoked     boolean not null default false,
  created_at  timestamptz not null default now(),
  last_seen   timestamptz,              -- updated by the EA heartbeat (every minute) and on each sync
  login       text,
  server      text,
  balance     numeric
);
create index if not exists mt5_links_user_idx on public.mt5_links(user_id);
alter table public.mt5_links enable row level security;
drop policy if exists "owner_all" on public.mt5_links;
create policy "owner_all" on public.mt5_links
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
-- AI access (MCP): one private, revocable link per AI client. Safe to re-run.
create table if not exists public.mcp_tokens (
  token       text primary key,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  label       text,
  hide_money  boolean not null default false,   -- true = AI sees R only, no dollar amounts
  revoked     boolean not null default false,
  created_at  timestamptz not null default now(),
  last_used   timestamptz
);
create index if not exists mcp_tokens_user_idx on public.mcp_tokens(user_id);
alter table public.mcp_tokens enable row level security;
drop policy if exists "owner_all" on public.mcp_tokens;
create policy "owner_all" on public.mcp_tokens
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
-- No anon policy: the MCP endpoint reads through the server-only service-role key after checking the token.
-- Automatic trade charts: the candles around each synced trade, sent by the MT5 EA.
-- Kept apart from trades so the journal stays quick to load. Safe to re-run.
create table if not exists public.trade_charts (
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  trade_id    text not null,
  complete    boolean not null default false,  -- false until enough time has passed after the exit
  measures    jsonb not null default '{}'::jsonb,
  data        jsonb not null,
  updated_at  timestamptz not null default now(),
  primary key (user_id, trade_id)
);
alter table public.trade_charts enable row level security;
drop policy if exists "owner_all" on public.trade_charts;
create policy "owner_all" on public.trade_charts
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
