# Percsmarket

A Solana launchpad for prediction markets where every belief you hold is capital: trade it with leverage, use it as collateral, stack it into parlays and cash it out live.

**Live demo:** https://percsmarkets.fun (Solana devnet)

- **Launch** — connect your wallet, post a 50 USDC bond and 100 USDC seed liquidity: permissionless YES/NO markets on a fixed-product AMM. The creator pass is issued in the same signature.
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

## Long Tail × CoinGecko

> Entry for **Long Tail: a CoinGecko API Hackathon on Solana** (Trading & Financial Markets track). The list below is the hackathon feature set. Live at https://percsmarkets.fun; try `/create` → "Any Solana token (CoinGecko)".

**The feature: long-tail markets, powered by CoinGecko.** Pyth feed markets only cover a few assets (SOL, BTC, ETH). CoinGecko covers every listed coin and every Solana token with a pool, so anyone can open a market on **any Solana token**, with odds, risk and resolution evidence that all come from CoinGecko data.

### What was built during the hackathon

1. **CoinGecko server layer** (`app/src/lib/coingecko/`, `app/src/app/api/cg/*`): a typed Pro API client with timeouts, caching (60 s prices, 10 min history), in-flight request dedupe and clear 401/429 handling. The key stays on the server.
2. **Fair-odds model** (`packages/sdk/src/model/`): realized volatility from CoinGecko history, `P(S_T ≥ K) = N(d2)` under a driftless lognormal, and a strike suggester at the 90/75/50/25/10 % levels. Unit and property tests included.
3. **Any-token market creation** (`/create` → "Any Solana token (CoinGecko)"): search coins and Solana tokens, see the live price and a risk card, pick a suggested strike or type one, and see the model odds before launching.
4. **Fair odds vs market odds** on every CoinGecko-referenced market *and* on the existing Pyth SOL/BTC/ETH markets: the model probability, the pool's mark price, the gap in points, and a plain-language note.
5. **Risk card and leverage guard**: pool liquidity, 24h volume, realized volatility, market cap, FDV and pool age. Thin or volatile markets cap the leverage slider at 3x or 1x, and the card says why.
6. **Resolution helper**: after expiry it shows the CoinGecko price at, or first after, expiry, with its timestamp and the outcome it implies. It pre-selects that outcome for the creator and shows the same evidence to anyone deciding whether to dispute.
7. **Attribution**: a linked "Powered by CoinGecko API" credit next to every block of CoinGecko data.
8. **Opening odds from the model**: after `create_market`, the creator's flow buys the side that moves the pool from 50% to the model's fair odds (clamped to 5–95%). It goes in the same transaction when that fits, otherwise as a guided second step. The size comes from `tradeToPrice` (`packages/sdk/src/model/opening.ts`), and tests check the resulting pool price.
9. **correlation_tag from CoinGecko categories**: the first match from a curated list (Meme, AI, Gaming, RWA, DeFi, Solana Ecosystem), else the coin id, is hashed to the on-chain `correlation_tag` (`packages/sdk/src/model/category.ts`). Create and market pages show "Category: Meme (CoinGecko) · parlays can't combine two Meme markets", and the parlay builder explains `CorrelatedLegs` in plain language.
10. **Trending launchpad**: a strip on `/create` and `/markets` with CoinGecko trending coins, trending Solana pools and new Solana pools (price, 24h change, liquidity). **Make a market** pre-fills the create form with that token, a suggested expiry and the model's 50% strike.
11. **Price vs strike chart**: on CoinGecko-modelled market pages, 7 days of CoinGecko price with the strike line, an expiry marker and a "+12.3% to strike · currently NO" readout.

### How the CoinGecko API is used

| Endpoint | Route | Feature |
|---|---|---|
| `GET /search` | `/api/cg/search` | Token search: listed coins |
| `GET /onchain/search/pools?network=solana&include=base_token` | `/api/cg/search` | Token search: Solana tokens and their deepest pool |
| `GET /coins/{id}?include_categories_details=true` | `/api/cg/coin/:id` | Live price, market cap, FDV, 24h volume (coins and Pyth markets); category ids for `correlation_tag` |
| `GET /onchain/networks/solana/tokens/{mint}` | `/api/cg/token/:mint` | Token valuation (market cap, FDV) for the risk card |
| `GET /onchain/networks/solana/tokens/{mint}/pools` | `/api/cg/token/:mint/pools` | Top pools by liquidity and volume |
| `GET /onchain/networks/solana/pools/{pool}` | `/api/cg/pool/:pool?token=` | Live price, liquidity, 24h volume and age of the pinned pool |
| `GET /coins/{id}/market_chart` | `/api/cg/history?coin=` | Volatility history for coins |
| `GET /onchain/networks/solana/pools/{pool}/ohlcv/{hour\|day}` | `/api/cg/history?pool=` | Volatility history for on-chain tokens |
| `GET /coins/{id}/ohlc?days=7\|30\|90&interval=hourly\|daily` | `/api/cg/history?coin=&tf=1h\|4h\|1d` | Candles for the strike chart (coins) |
| `GET /onchain/networks/solana/pools/{pool}/ohlcv/{hour\|day}?aggregate=1\|4` | `/api/cg/history?pool=&token=&tf=1h\|4h\|1d` | Candles for the strike chart (on-chain tokens) |
| `GET /coins/{id}/market_chart/range` | `/api/cg/price-at?coin=` | Price at expiry (resolution) for coins |
| `GET /onchain/networks/solana/pools/{pool}/ohlcv/minute` (falls back to `hour`) | `/api/cg/price-at?pool=` | Price at expiry (resolution) for on-chain tokens |
| `GET /search/trending` | `/api/cg/trending` | Launchpad: trending coins (price, 24h change) |
| `GET /onchain/networks/solana/trending_pools?include=base_token` | `/api/cg/trending` | Launchpad: trending Solana pools (price, 24h change, liquidity) |
| `GET /onchain/networks/solana/new_pools?include=base_token` | `/api/cg/trending` | Launchpad: new Solana pools (under 48h old) |

The price history routes also drive the price-vs-strike chart.

`/api/cg/*` only serves this site: requests must come from its own pages (`Sec-Fetch-Site`/`Origin`/`Referer`, localhost in development, plus any hosts in `CG_ALLOWED_HOSTS`). Each IP is limited to 90 requests a minute, counted in memory per server instance.

When CoinGecko fails or a value is missing, the UI shows an empty or error state ("n/a", "CoinGecko data unavailable"). It never shows a fallback number.

### How a long-tail market is stored

Long-tail markets are **creator-resolved** markets on chain. Nothing in the Anchor program changed. The CoinGecko reference lives in the question's existing `resolutionSource` field, in a strict, versioned format:

```
CoinGecko v1 · coin:<coin id> · ≥ 187 USD
CoinGecko v1 · solana:<mint> · pool:<pool address> · ≥ 0.0000231 USD
```

- On-chain tokens pin the exact pool chosen at creation, and resolution reads that same pool.
- Strikes keep every significant digit, so tiny-priced tokens work.
- `parseCgReference` (`packages/sdk/src/reference.ts`) returns a typed result or `null`. Anything that doesn't parse is shown as a normal creator market.
- Hashes of existing questions are unchanged, and there's a test for it.

### How Solana is used

- **Program:** `AEYmDZPNY6BwtZVJenpfpf3ctjYTGTsviQWNFNLSZqVi` on **devnet** (`deployments/devnet.json`), with test USDC mint `F22bM75zDvdiLHBmxsvME1z4ZU88mkcgVJZBxUpEFAyV` (use the in-app faucet).
- **Wallet:** Solflare via the Solana wallet adapter. Launching a market takes a creator pass, which the verifier issues to any wallet in one click (open mode). Spam protection is the bond, the seed liquidity and a cap of 3 open markets per pass. World ID passes are still supported with `CREATOR_PASS_MODE=worldid` and `NEXT_PUBLIC_WORLD_ID_PASS=1`.
- **On-chain markets:**
  - Each long-tail market is a real `create_market` (creator kind) with YES/NO SPL mints, an AMM, decaying leverage, parlays and cross-collateral.
  - Resolution is `propose_outcome` → dispute window → `finalize_market` on chain. The CoinGecko evidence informs the proposal and any dispute.

### Leverage guard is UI-only

The risk card's 3x and 1x caps limit the **slider in this app**. The on-chain leverage cap is still the decay schedule from `BACKEND.md` §7.1; the program does not know about CoinGecko risk tiers. Thresholds are named constants in `packages/sdk/src/model/risk.ts`. While CoinGecko data is loading or unavailable, the app holds leverage at 3x.

### Run it

```sh
bun install
cp .env.example app/.env.local      # PowerShell: Copy-Item .env.example app/.env.local
# add your CoinGecko Pro (Analyst) key to app/.env.local:
#   COINGECKO_API_KEY=...            (server-only; never NEXT_PUBLIC_)
bun run dev                         # http://localhost:3000/create → "Any Solana token (CoinGecko)"
bun run check                       # SDK tests (model, reference) + production build
cd app && bun test                  # CoinGecko client, routes and guard tests (mocked fetch)
```

On Vercel, set `COINGECKO_API_KEY` as a server environment variable. The other variables have devnet defaults.

### Screenshots

| | |
|---|---|
| `docs/screenshots/01-create-longtail.png`: **TODO**, create a market on a long-tail token | `docs/screenshots/02-fair-odds.png`: **TODO**, fair odds vs market |
| `docs/screenshots/03-risk-guard.png`: **TODO**, risk card capping leverage | `docs/screenshots/04-resolution.png`: **TODO**, resolution helper |

## License

MIT
