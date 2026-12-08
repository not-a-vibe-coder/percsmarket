-- Devnet faucet claims: one per wallet per cooldown, a few per IP per day.
create table if not exists faucet_claims (
  id bigserial primary key,
  wallet text not null,
  ip text,
  signature text,
  claimed_at timestamptz not null default now()
);
create index if not exists faucet_claims_wallet_idx on faucet_claims(wallet, claimed_at desc);
create index if not exists faucet_claims_ip_idx on faucet_claims(ip, claimed_at desc);
