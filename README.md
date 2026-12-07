# Percsmarket

A Solana launchpad for prediction markets where every belief you hold is capital: trade it with leverage, use it as collateral, stack it into parlays and cash it out live.

- **Launch** — World ID–gated, permissionless YES/NO markets seeded on a fixed-product AMM.
- **Leverage** — long/short any market; the leverage cap decays to 1x before resolution, so the 0/1 jump cannot create bad debt.
- **Cross-collateral** — pledge YES/NO tokens and parlay tickets into one margin account, with risk-based haircuts.
- **Parlays** — 2–5 legs, live cash-out priced from current odds; live tickets are themselves collateral.

Read [`OVERVIEW.md`](./OVERVIEW.md) for the product and [`BACKEND.md`](./BACKEND.md) for the spec (source of truth for all math, accounts and instructions).

## Repo layout

```
app/                  Next.js frontend
packages/sdk/         TS mirror of on-chain math (+ PDA helpers, ix builders)
programs/percsmarket/  Anchor program
services/             verifier/ keeper/ indexer/
tests/                integration and scenario tests
```

## Getting started

Requires [Bun](https://bun.sh) 1.4+.

```sh
bun install
cp .env.example app/.env.local   # PowerShell: Copy-Item .env.example app/.env.local
bun run dev                      # http://localhost:3000
bun run test                     # SDK math tests
bun run check                    # tests + production build
```

Backend service setup and API contract: [`BACKEND.md`](./BACKEND.md), [`services/indexer/README.md`](./services/indexer/README.md), [`services/verifier/README.md`](./services/verifier/README.md), and [`services/keeper/README.md`](./services/keeper/README.md). Services can be containerized with `services/Dockerfile` using the repo root as build context and `--build-arg SERVICE=indexer|verifier|keeper`. The Anchor program and generated IDL must be built separately before deploying indexer/keeper workers.

Routes: `/` landing, `/onboarding` (two info pages, then sign-up with Solflare).

## License

MIT
