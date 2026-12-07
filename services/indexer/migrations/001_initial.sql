create extension if not exists pgcrypto;

create table if not exists indexed_events (
  signature text not null,
  event_index integer not null,
  slot bigint not null,
  block_time timestamptz,
  event_name text not null,
  program_id text not null,
  payload jsonb not null,
  received_at timestamptz not null default now(),
  primary key (signature, event_index)
);
create index if not exists indexed_events_slot_idx on indexed_events(slot desc);

create table if not exists markets (
  address text primary key,
  creator text not null,
  question_uri text not null,
  kind text not null check (kind in ('feed','creator')),
  expiry bigint not null,
  status text not null check (status in ('trading','expired','proposed','disputed','resolved')),
  outcome text check (outcome in ('yes','no','invalid')),
  yes_mint text not null,
  no_mint text not null,
  mark_price numeric(20,0) not null default 500000,
  correlation_tag text,
  created_slot bigint not null,
  updated_at timestamptz not null default now()
);
create index if not exists markets_status_expiry_idx on markets(status, expiry);
create index if not exists markets_creator_idx on markets(creator);

create table if not exists trades (
  signature text not null,
  event_index integer not null,
  market text not null references markets(address),
  trader text not null,
  side text not null check (side in ('yes','no')),
  direction text not null check (direction in ('buy','sell')),
  amount numeric(30,0) not null,
  price numeric(20,0) not null,
  slot bigint not null,
  block_time timestamptz,
  primary key(signature,event_index)
);
create index if not exists trades_market_time_idx on trades(market, block_time desc);

create table if not exists price_points (
  market text not null references markets(address),
  slot bigint not null,
  block_time timestamptz not null,
  spot_price numeric(20,0) not null,
  mark_price numeric(20,0) not null,
  volume numeric(30,0) not null default 0,
  primary key(market,slot)
);
create index if not exists price_points_market_time_idx on price_points(market,block_time desc);

create table if not exists positions (
  address text primary key,
  margin_account text not null,
  owner text not null,
  market text not null references markets(address),
  side text not null check(side in ('yes','no')),
  shares numeric(30,0) not null,
  entry_price numeric(20,0) not null,
  opened_at bigint not null,
  status text not null default 'open',
  updated_slot bigint not null
);
create index if not exists positions_owner_status_idx on positions(owner,status);

create table if not exists margin_accounts (
  address text primary key,
  owner text not null unique,
  usdc_balance numeric(30,0) not null default 0,
  equity numeric(30,0),
  initial_margin numeric(30,0),
  maintenance_margin numeric(30,0),
  updated_slot bigint not null
);
create table if not exists pledges (
  address text primary key,
  margin_account text not null references margin_accounts(address),
  pledge_kind text not null check(pledge_kind in ('token','parlay')),
  asset text not null,
  amount numeric(30,0),
  updated_slot bigint not null
);

create table if not exists parlays (
  address text primary key,
  owner text not null,
  stake numeric(30,0) not null,
  potential_payout numeric(30,0) not null,
  status text not null,
  pledged_to text,
  updated_slot bigint not null
);
create table if not exists parlay_legs (
  ticket text not null references parlays(address),
  leg_index integer not null,
  market text not null references markets(address),
  side text not null check(side in ('yes','no')),
  entry_price numeric(20,0) not null,
  state text not null,
  primary key(ticket,leg_index)
);
create table if not exists resolutions (
  market text primary key references markets(address),
  outcome text not null,
  resolved_slot bigint not null,
  block_time timestamptz
);

create table if not exists vault_flows (
  signature text not null,
  event_index integer not null,
  owner text not null,
  kind text not null,
  amount numeric(30,0) not null,
  slot bigint not null,
  block_time timestamptz,
  primary key(signature,event_index)
);
create table if not exists keeper_jobs (
  id bigserial primary key,
  kind text not null,
  target text not null,
  due_at timestamptz not null default now(),
  status text not null default 'queued' check(status in ('queued','running','done','failed')),
  attempts integer not null default 0,
  last_error text,
  unique(kind,target,status)
);
create index if not exists keeper_jobs_due_idx on keeper_jobs(due_at) where status='queued';

-- Read API access is server-side through DATABASE_URL. Never expose this connection string to the browser.
