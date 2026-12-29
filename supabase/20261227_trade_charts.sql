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
