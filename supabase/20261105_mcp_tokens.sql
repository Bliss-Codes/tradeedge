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
