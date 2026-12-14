# Handoff log

Append a short note at the end of each session: what changed, what's half-done, what's next, open questions.

## 2026-12-07 (evening) — program, SDK parity, keeper, tests

**Changed**
- **Program:** every §12 instruction is implemented (43 total), plus `initialize_pools`, `liquidate_pledge_tokens`, `liquidate_pledge_parlay` and `cover_shortfall`. Math lives in `programs/percsmarket/src/math/` with unit and property tests; cross-margin health is in `src/health.rs`. Decisions the spec left open are listed in BACKEND.md §18.
- **Scaffold fixes:** the placeholder program ID decoded to 30 bytes (the crate never compiled); `l_max_bps: 100_000` overflowed `u16`; `idl-build` was missing `anchor-spl/idl-build`.
- **Program ID:** now `AEYmDZPNY6BwtZVJenpfpf3ctjYTGTsviQWNFNLSZqVi`. The keypair is at `target/deploy/percsmarket-keypair.json` on Jack's machine (gitignored). Ask for it before deploying, or generate a new one and update `declare_id!`, `Anchor.toml`, `.env.example` and `packages/sdk/src/pda.ts`.
- **SDK:** new `amm`, `haircut`, `margin` and `pda` modules, and parlay rounding now matches the program step by step. Parity: `programs/percsmarket/tests/parity.rs` writes 10k vectors and `packages/sdk/test/parity.test.ts` replays them. Both pass.
- **IDL:** `bun run idl` (or `scripts/build-idl.sh`) builds it with cargo alone and copies it to `@percsmarket/sdk/idl`, which the indexer and keeper import.
- **Verifier:** zero-pads the nullifier so its signed bytes match what `register_human` rebuilds.
- **Indexer:**
  - Decoded events had snake_case fields and object enums (`{ yes: {} }`), which broke every projection; they are now normalized.
  - Proposals and disputes are tracked, and `finalize_market` jobs are scheduled.
  - Migration `002` fixes the `unique(kind,target,status)` collision that would fail the second finished TWAP job.
- **Keeper:** real adapters for `update_twap` (self-rescheduling), `accrue_borrow`, `finalize_market`, `settle_positions` and `settle_parlay_legs`. Finished jobs are deleted; failures re-queue with backoff up to 8 attempts. It needs `KEEPER_KEYPAIR` (a JSON keypair path).
- **Tests:** `tests/` has the LiteSVM scenarios from §15. CI (`Backend` → `integration`) builds the program to SBF and runs them.

**Half-done**
- The keeper's `resolve_feed_market` must post a Pyth update (Hermes → receiver) before calling the instruction.
- Nothing is deployed to devnet yet.

**Next**
- Deploy to devnet. The admin must run `initialize_config` and `initialize_pools`, then seed the vault with `vault_deposit`.
- For a live demo, call `update_config` with short `tau_ramp`/`tau_cut`/windows (see `FAST` in `tests/src/harness.ts`) so decay and resolution happen in minutes.

**Open questions**
- Who holds the arbiter key?
- Which USDC mint on devnet (a protocol-owned test mint or Circle's devnet USDC)?

## 2026-12-07 — backend foundations

**Changed**
- Added service workspaces/scripts for the Hono verifier and indexer plus the Bun keeper, shared API/event request types in `packages/sdk/src/contracts.ts`, backend environment examples, and a generic service Dockerfile.
- Added a Postgres migration for indexed events and read models, Helius Anchor-log decoding using the generated IDL, idempotent event ingestion/projections, read API routes, and durable keeper job queue claiming/retry behavior.
- Added verifier proof-forwarding and Ed25519 attestation signing. Canonical signed bytes are `wallet:nullifier_hash:valid_until` in UTF-8; the future on-chain identity instruction must use the same encoding.
- Added Anchor workspace/program scaffolding, risk/account layouts, protocol event definitions, errors, and config init/update/pause handlers.

**Half-done**
- The Anchor program is only a control-plane skeleton; protocol instructions, transfer constraints, arithmetic, oracle validation, and account sizing for most PDAs remain undone.
- Indexer event decoding requires a generated IDL matching the deployed program. Some read models and calculated account health still need complete event fields and SDK math.
- Keeper job claiming works, but transaction construction/submission is deliberately not implemented until instruction builders and IDL exist.
- World ID cloud request shape and signing key/public key alignment need confirmation for the selected World app.

**Next for Dev 2**
- Implement Anchor math and instructions from `BACKEND.md`, including all health rechecks and event emission; generate IDL and replace the placeholder program ID.
- Complete remaining event projections and keeper instruction adapters, then verify World ID cloud integration and signature parity.
- Configure/deploy Postgres, RPC, Helius webhook, service secrets and container builds. Run the repo's tests/security review before any deployment.

**Open questions**
- Confirm actual World ID verification endpoint/payload for the app.
- Confirm production hosting and Postgres/Supabase connection policy.
- `BACKEND.md` does not specify a borrow-index scale or fully define AMM sell rounding; resolve before those instruction implementations.

## 2026-12-03 — frontend: landing + onboarding

**Changed**
- `app/`: Next.js 16 + Tailwind v4 + GSAP/Lenis + Three.js. Design tokens and glass utility in `src/app/globals.css`; Space Grotesk / JetBrains Mono.
- Landing (`/`): intro (pixel icons morph into "Belief is capital") → category flood hero with measured panel wipe → pinned how-it-works where a WebGL YES/NO coin flips per step and a ticket storm blows out → markets grid where the coin lands on its card → parlay story (fan → scatter → pile → wheel → aurora window with a live `ParlaySlip` → zoom to black) → sideways manifesto → closing CTA.
- One fixed WebGL canvas (`components/three/CoinStage.tsx`) draws the travelling coin; sections publish state through `coinStore` and DOM anchors `[data-coin-anchor]`.
- Onboarding (`/onboarding?step=1..3`): two info pages with round 3D orbs, then sign-up (Arcana-style split) with Solflare-first wallet connect via wallet-adapter.
- `packages/sdk`: `fixed`, `params` (BACKEND.md §9 defaults), `decay` (§7.1), `parlay` (§10) with unit + property tests. `DecayChart` and `ParlaySlip` use them for every number.

**Half-done / placeholders**
- Market data is preview fixtures (`app/src/content/previewMarkets.ts`), labelled as such; swap for the indexer read API when it exists.
- Landing cash-out values move on a preview random walk (`useLiveMarks`), not real marks.
- World ID on sign-up is a "Soon" state; needs IDKit + verifier `POST /verify`.
- Display name/email are stored in localStorage only — no profile endpoint yet.

**Next**
- App shell: markets list, market page with trade panel (leverage slider + `DecayChart`), `CollateralStack`, parlay builder.
- SDK: AMM, position, haircut, margin math (mirror programs/percsmarket/src/math once Skipp lands it; add parity test).

**Open questions**
- `entry = mark ± open_spread` (§7.2): absolute spread on the side price (as §10.1) or relative? SDK parlay uses absolute.
- Borrow index scale isn't specified in BACKEND.md.

## 2026-12-08 — devnet live, hosted backend, app pages wired

**Changed**
- Program deployed to devnet (`AEYmDZPNY6BwtZVJenpfpf3ctjYTGTsviQWNFNLSZqVi`), demo params, test USDC mint `F22bM75z…` (mint authority = faucet wallet), vault seeded with 250k.
- `services/api`: one Render service (indexer + webhook + verifier + faucet + keeper + keepalive) at https://percsmarket.onrender.com. Root `Dockerfile`; wildcard CORS (`percsmarket-*.vercel.app`).
- App: `(app)` route group with wallet/chain/slip providers and shell. Pages: `/markets`, `/markets/[address]` (buy/sell/leverage via `OrderTicket`, decay chart, resolution, your stake), `/parlay`, `/portfolio` (CollateralStack, margin, pledges, tickets), `/vault`, `/create`. Reads come straight from chain; the API is used for questions, candles and the faucet.

**Half-done**
- World ID: IDKit v4 needs an RP-signed `rp_context` and returns a new proof format; the verifier still speaks the v2 API. `/create` shows a clear "not configured" state until the World app exists.
- The order container is rebuilt from the partial cdc-* snippet; swap in the full original if it differs.

**Next**
- Seed demo markets on devnet (needs a creator pass for the deployer).
- World ID 4.0 wiring (verifier + IDKit), then live end-to-end smoke test of create → trade → resolve.

## 2026-12-14 — `longtail` branch: CoinGecko long-tail markets (hackathon)

**Changed**
- `app/src/lib/coingecko/` + `app/src/app/api/cg/*`: server-only CoinGecko Pro client (`COINGECKO_API_KEY`), caching, dedupe, 401/429 handling. Routes: search, coin, token, token pools, pool, history, price-at.
- `packages/sdk/src/model/`: fair-odds model (realized vol, lognormal `N(d2)`, strike suggester) and risk tiers. `packages/sdk/src/reference.ts`: the `CoinGecko v1 · …` reference stored in `resolutionSource` (no schema change; legacy question hashes pinned in a test).
- `/create` has a third mode, "Any Solana token (CoinGecko)". Market pages for CoinGecko-referenced markets and Pyth SOL/BTC/ETH markets show fair odds vs market and a risk card; leverage is capped in the UI only. `ResolutionPanel` shows CoinGecko price-at-expiry evidence and pre-selects the implied outcome.
- App tests: `cd app && bun test` (mocked fetch). `bun run check` still runs only the SDK tests and the build.
- CLAUDE.md and OVERVIEW now say Bricolage Grotesque (the font the app actually uses).

**Half-done**
- Screenshots: placeholders in `docs/screenshots/README.md`.

**Next**
- Decide later whether to add a typed `reference` field to the question schema (needs an indexer change on `main`).

**Open questions**
- Should the risk thresholds (`packages/sdk/src/model/risk.ts`) be tuned against real long-tail pools after the demo?

## 2026-12-14 — `longtail` merged into `main`

**Changed**
- `longtail` was fast-forwarded into `main`; the CoinGecko long-tail features now ship from `main` to https://percsmarkets.fun.
- Later `longtail` work also landed: opening odds from the model, `correlation_tag` from CoinGecko categories, the trending launchpad, the price-vs-strike chart, minute-precision price at expiry for quiet pools, and a same-site check plus per-IP rate limit on `/api/cg/*`.

**Next**
- Add `COINGECKO_API_KEY` to Vercel (Production) and redeploy, then smoke-test https://percsmarkets.fun.
- Capture the screenshots listed in `docs/screenshots/README.md`.

## 2026-12-14 — open creator passes (World ID no longer required)

**Changed** (no program change, no redeploy)
- `services/verifier`: `CREATOR_PASS_MODE=open|worldid` (default `open`). Open mode adds `POST /verifier/pass {wallet}`: nullifier `sha256("percsmarket:creator-pass:open:v1:" + wallet)`, same attestation bytes as before, 10 passes/hour per IP. `/rp-context` and `/verify` only run in `worldid` mode. Tests port the program's ed25519 parser to check parity.
- `/create`: no pass → "Get creator pass + launch market" puts `[ed25519, register_human, create_market]` in one transaction (measured to fit); the CoinGecko opening trade follows as step 2/2. A standalone "Get creator pass" button is also there. World ID UI is lazy-loaded behind `NEXT_PUBLIC_WORLD_ID_PASS=1`.
- SDK `RiskParams.maxOpenMarkets` (from `Config`), used to block launches past the cap with a clear message.
- Landing, onboarding, README, OVERVIEW, BACKEND §4.1/§13.1 and CLAUDE.md now describe bonded launches.

**Next**
- Set `CREATOR_PASS_MODE=open` on the Render service (or leave it unset; open is the default) and redeploy it, then smoke-test a launch on https://percsmarkets.fun with a fresh wallet.

**Open questions**
- Open mode has no sybil resistance: one person can create many wallets. The bond, seed and cap make spam costly, not impossible.

## 2026-12-14 — bento dashboards and coupon-dust bet flow

**Changed**
- `app/src/components/app/grid.tsx`: shared 12/8/4-column bento (`Bento`, `Cell`, `Card`, `StatTile`, `Chip`, `PageHead`, `Ring`, `SegBar`, `Progress`); icons from `lucide-react`.
- Markets and Portfolio rebuilt on it. Tile numbers come from `app/src/lib/dashboard.ts` (pool value via SDK `notional`/`sidePrice`; tested).
- Coupon-dust animation: `components/ui/coupon-dust-checkout.tsx` (third-party, copied in; not rendered), `lib/dust.ts` (shared overlay: `flyDust`, `burstDust`, `dissolveOut`), `components/app/Ticket.tsx`. Used by TradePanel (pick a side → dust into the order chip), `OrderTicket` (rolling total, badge burst), the floating `BetSlipDock` (market `+` → dust into the slip) and the Parlay leg list.

**Next**
- Click through on a real wallet: the dust paths and dock placement haven't been checked in a browser.
