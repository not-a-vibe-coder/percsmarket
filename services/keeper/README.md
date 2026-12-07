# Keeper

Long-running Bun worker. It claims due jobs from `keeper_jobs` with `FOR UPDATE SKIP LOCKED`, exposes `/health`, and connects to the configured Solana RPC and program ID. Jobs are created by indexer projections for market TWAP updates, feed-market resolution, and post-resolution position/parlay settlement.

The worker intentionally stops before transaction submission: generated IDL exists only after the Anchor workspace is built, and instruction accounts/builders are not implemented yet. `executeJob` is the adapter seam Dev 2 should complete with generated Anchor methods and keeper signing configuration. Program validation remains authoritative; keeper-side checks only avoid wasted transactions.

Required environment: `DATABASE_URL`, `SOLANA_RPC_URL`, `PERCSMARKET_PROGRAM_ID`. Optional `KEEPER_POLL_MS` (default 15 seconds), `KEEPER_PORT` (8789), and `PGSSL`. Failed jobs are retried with bounded exponential backoff.
