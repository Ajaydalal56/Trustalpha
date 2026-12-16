-- TrustAlpha trading desk: accounts, saved setup and practice trades.
-- Safe to run more than once. Sign-in itself is handled by Supabase Auth.

create table if not exists public.desk_settings (
  user_id    uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  settings   jsonb not null default '{}'::jsonb check (pg_column_size(settings) < 4000),
  updated_at timestamptz not null default now()
);

create table if not exists public.trades (
  id          uuid primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  mode        text not null default 'paper' check (mode = 'paper'),
  traded_at   timestamptz,                       -- empty for trades made before dates were kept
  index_id    text not null check (length(index_id) <= 40),
  strategy_id text not null check (length(strategy_id) <= 40),
  side        text not null check (side in ('Buy', 'Sell')),
  qty         numeric not null check (qty > 0),
  entry       numeric not null,
  exit        numeric not null,
  stop_loss   numeric,
  target      numeric,
  closed_by   text not null check (length(closed_by) <= 200),
  pnl         numeric not null,
  market_in   text check (length(market_in) <= 20),
  market_out  text check (length(market_out) <= 20),
  events      jsonb not null default '[]'::jsonb check (pg_column_size(events) < 100000),
  created_at  timestamptz not null default now()
);
create index if not exists trades_user_time on public.trades (user_id, traded_at desc);

-- Each person can reach only their own rows.
alter table public.desk_settings enable row level security;
alter table public.trades        enable row level security;

revoke all on public.desk_settings, public.trades from anon, authenticated;
grant select on public.desk_settings, public.trades to authenticated;
grant insert (user_id, settings, updated_at), update (user_id, settings, updated_at) on public.desk_settings to authenticated;
-- Trades can be added and read, never edited or deleted, so the record stays complete.
grant insert (id, user_id, traded_at, index_id, strategy_id, side, qty, entry, exit, stop_loss, target, closed_by, pnl, market_in, market_out, events)
  on public.trades to authenticated;

drop policy if exists "own settings: read"   on public.desk_settings;
drop policy if exists "own settings: add"    on public.desk_settings;
drop policy if exists "own settings: change" on public.desk_settings;
drop policy if exists "own trades: read"     on public.trades;
drop policy if exists "own trades: add"      on public.trades;
create policy "own settings: read"   on public.desk_settings for select to authenticated using ((select auth.uid()) = user_id);
create policy "own settings: add"    on public.desk_settings for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own settings: change" on public.desk_settings for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own trades: read"     on public.trades for select to authenticated using ((select auth.uid()) = user_id);
create policy "own trades: add"      on public.trades for insert to authenticated with check ((select auth.uid()) = user_id);
