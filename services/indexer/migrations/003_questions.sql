-- Market question bodies, content-addressed: markets.question_uri = 'percs:q:' || hash,
-- hash = sha256(body) over the canonical JSON from @percsmarket/sdk (question.ts).
create table if not exists questions (
  hash text primary key check (hash ~ '^[0-9a-f]{64}$'),
  body jsonb not null,
  created_at timestamptz not null default now()
);
