# Indexer and read API

Hono service that decodes Anchor events from Helius raw transaction webhooks, stores an idempotent event log, updates SQL read models, and serves the frontend API.

## Local setup

1. Set `DATABASE_URL`, `PERCSMARKET_PROGRAM_ID`, and `HELIUS_WEBHOOK_SECRET`.
2. Run `bun run migrate` to apply `migrations/*.sql` in order. It's tracked in `schema_migrations`, so it's safe to re-run.
3. The IDL ships in `@percsmarket/sdk/idl`. Regenerate it with `bun run idl` after program changes.
4. Run `bun run dev:indexer` from the repository root (port 8787 by default).

The webhook expects Helius raw transactions with `signature`, `slot`, and `meta.logMessages` (or `logs`). It accepts either an array or `{ "events": [...] }`. Each transaction is decoded using the deployed program ID and generated IDL. Events are keyed by `(signature,event_index)`; duplicate delivery is safe. Send `Authorization: Bearer $HELIUS_WEBHOOK_SECRET`.

## Read contract

All routes return JSON and expose decimal token quantities/prices as strings to avoid JavaScript precision loss.

| Route | Response |
|---|---|
| `POST /api/questions` | body `QuestionMeta` → `201 {data:{hash, uri}}`. Put `uri` (`percs:q:<sha256>`) into `create_market` |
| `GET /api/questions/:hashOrUri` | `{data:{hash, uri, body}}`. `body` re-hashes to `hash` (`questionHash` in the SDK) |
| `GET /api/markets?limit=30&cursor=` | `{data: MarketSummary[], nextCursor}`; each market includes `question` (the body, or `null`) |
| `GET /api/markets/:id` | `{data: MarketSummary}` |
| `GET /api/markets/:id/candles?tf=1m` | `{data: Candle[]}`; supported `1m,5m,15m,1h,1d` |
| `GET /api/accounts/:owner` | `{data:{margin,positions,pledges}}` |
| `GET /api/parlays/:owner` | `{data: Parlay[]}` |
| `GET /api/vault` | `{data:{deposits,withdrawals}}` |
| `GET /api/keeper/queue` | authenticated internal queue view |
| `GET /health` | liveness + database connectivity |

The market/account/parlay routes are read projections. Account health is not calculated until the SDK's account-health implementation and complete position, pledge, and market event projections land. The queue view requires `Authorization: Bearer $KEEPER_QUEUE_TOKEN`.

## Event projection status

Every decoded event is persisted. `MarketCreated`, `Trade`, `TwapUpdated`, and `MarketResolved` currently project into their read tables. Remaining event projections are listed in `BACKEND.md` and are part of the Dev 2 handoff. Helius retries are idempotent; downstream effects occur in the same database transaction as the indexed event insert.
