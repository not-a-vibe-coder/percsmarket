# Percsmarket — Backend Spec

Companion to [`OVERVIEW.md`](./OVERVIEW.md). This file covers the on-chain program, its math, and the off-chain services (verifier, keeper, indexer).

---

## 1. Components

| Component | Stack | Responsibility |
|---|---|---|
| `programs/percsmarket` | Rust, Anchor | All state and money: markets, AMM, leveraged positions, margin accounts, parlays, vault, resolution |
| `services/verifier` | TypeScript (Hono) | Issues creator passes: signs the ed25519 attestation `register_human` checks (open mode: per wallet; World ID mode: per verified human) |
| `services/keeper` | TypeScript | Permissionless cranks: TWAP, borrow accrual, deleverage, liquidate, resolve, settle |
| `services/indexer` | TypeScript + Postgres/Supabase | Ingests program events and serves the read API to the frontend |
| `packages/sdk` | TypeScript | PDA helpers, instruction builders, and TS copies of all on-chain math (used by the UI and the keeper) |

External dependencies: **Pyth** pull oracle (`PriceUpdateV2`), **World ID** cloud verification (only with `CREATOR_PASS_MODE=worldid`), **Helius** (RPC and webhooks), **USDC** as the only collateral.

---

## 2. Units and conventions

- `PRICE_SCALE = 1_000_000`: prices (probabilities) are `u64` in `[0, 1_000_000]`.
- USDC has 6 decimals; all amounts are raw `u64` base units.
- Rates and ratios are in bps (`u16`/`u32`; `10_000` = 100%).
- All math uses `u128` intermediates and `checked_*` operations; rounding always favors the protocol.
- `side_price(side, p) = p` for YES and `PRICE_SCALE − p` for NO.
- `τ = market.expiry − now` (seconds until expiry).

---

## 3. Accounts (PDAs)

| Account | Seeds | Key fields |
|---|---|---|
| `Config` | `["config"]` | admin, arbiter (multisig), verifier_pubkey, usdc_mint, risk params (§9), paused |
| `HumanPass` | `["human", nullifier_hash]` | wallet, created_at, open_markets_count |
| `Market` | `["market", creator, market_nonce]` | creator, question_uri, kind, expiry, τ_ramp, τ_cut, yes_mint, no_mint, pool reserves (`r_yes`, `r_no`), amm_fee_bps, mark_price, oi_yes, oi_no, borrow_index, status, outcome, creator_bond, proposal, correlation_tag |
| `MarketTwap` | `["twap", market]` | ring buffer of 32 `{ts, cumulative_price}`, last_mark, last_update |
| `MarketLp` | `["mlp", market, owner]` | AMM LP shares (the creator's seed liquidity lives here) |
| `LiquidityVault` | `["vault"]` | usdc token account, total_shares, exposure per market, reserved_payouts |
| `VaultLp` | `["vlp", owner]` | shares, withdraw_requested_at |
| `InsuranceFund` | `["insurance"]` | usdc token account |
| `MarginAccount` | `["margin", owner]` | usdc_balance, positions `[Pubkey; 8]`, pledges `[Pledge; 8]`, flags |
| `PerpPosition` | `["pos", margin, market, side]` | shares, entry_price, borrow_index_snapshot, opened_at |
| `ParlayTicket` | `["parlay", owner, nonce]` | stake, legs `[Leg; 5]`, leg_count, potential_payout, status, pledged_to |

```rust
enum MarketKind { Feed { feed_id: [u8; 32], strike: i64, expo: i32, cmp: Cmp }, Creator }
enum MarketStatus { Trading, Expired, Proposed, Disputed, Resolved }
enum Outcome { Yes, No, Invalid }
enum Pledge { None, Token { market: Pubkey, side: Side, amount: u64 }, Parlay { ticket: Pubkey } }
struct Leg { market: Pubkey, side: Side, entry_price: u64, state: LegState /* Open | Won | Lost | Void */ }
```

Health checks need every position, pledge and market involved, so they are passed in `remaining_accounts` in a fixed order: positions → their markets/twaps → pledged markets → pledged tickets → ticket leg markets. Lists are capped at 8 positions and 8 pledges so a health check fits within the transaction's compute budget.

---

## 4. Market launch and identity

### 4.1 Creator pass → `HumanPass`
The program only checks the verifier's ed25519 attestation, so the verifier's `CREATOR_PASS_MODE` sets the policy. Nothing on chain changes between modes.

**Open mode (default).** `POST /pass { wallet }` signs `msg = (wallet, nullifier_hash, valid_until)` with `nullifier_hash = sha256("percsmarket:creator-pass:open:v1:" + base58 wallet)`, so each wallet maps to exactly one `HumanPass`. The endpoint is rate limited per IP. The frontend puts `[Ed25519Program verify, register_human, create_market]` in one transaction when it fits (it does for a standard launch). Spam protection is economic: `creator_bond`, `min_seed_liquidity` and `max_open_markets` per pass. This is no sybil protection: one person can open many wallets.

**World ID mode** (`CREATOR_PASS_MODE=worldid`, app flag `NEXT_PUBLIC_WORLD_ID_PASS=1`):
1. The frontend runs IDKit with action `percsmarket-creator` and signal set to the wallet pubkey.
2. `POST /verify` on the verifier: it checks the proof with World ID cloud verify, then signs `msg = (wallet, nullifier_hash, valid_until)` with the verifier's ed25519 key.
3. The frontend sends a transaction: `[Ed25519Program verify ix, register_human ix]`.
4. `register_human` reads the instructions sysvar, confirms the signer is `config.verifier_pubkey` and the message matches, then creates `HumanPass` at `["human", nullifier_hash]`. Because that address is unique per nullifier, each human can hold only one pass.

### 4.2 `create_market`
- Requires the creator's `HumanPass` and `open_markets_count < max_open_markets`.
- Transfers in `creator_bond` and `seed_liquidity` (each must be ≥ the configured minimum).
- Creates the YES/NO mints (the market PDA is the mint authority) and seeds the AMM with `r_yes = r_no = seed`, so the starting price is 0.5.
- Validates `expiry > now + τ_ramp + τ_cut + min_trading_window`.

---

## 5. AMM (fixed-product market maker)

Complete sets: 1 USDC ⇄ 1 YES + 1 NO, always.

- **Price:** `p_yes = r_no / (r_yes + r_no)`
- **Buy YES with `x` USDC** (after fee `f`): `x' = x·(1−f)`; mint `x'` YES and `x'` NO into the pool; `out = r_yes + x' − (r_yes · r_no) / (r_no + x')`; the user receives `out` YES.
- **Sell YES for USDC:** solve for the `x'` such that the pool, after taking in `shares` YES, can burn `x'` complete sets while keeping `r_yes·r_no` constant (closed form via the quadratic, rounded down).
- Buying and selling NO work symmetrically.
- Fees go to `MarketLp` holders (the creator's seed liquidity plus any later LPs).
- Every trade updates `MarketTwap` (§6).

---

## 6. Mark price (TWAP)

- On every trade or `update_twap` crank, append `{ts, cumulative += p_spot · Δt}`.
- `twap = (cum_now − cum_then) / (ts_now − ts_then)` over `twap_window`.
- `mark = clamp(twap, last_mark·(1 − max_dev), last_mark·(1 + max_dev))`.
- `mark` is the only price used for PnL, health, haircuts, cash-outs and liquidation. Spot price is used only for spot fills.

---

## 7. Leveraged positions

### 7.1 Decay schedule
Let `r(t)` be the decay progress: 0 before the ramp starts, 1 at the cutoff, linear in between.

```
r(τ) = 0                                  if τ ≥ τ_cut + τ_ramp
     = 1 − (τ − τ_cut) / τ_ramp           if τ_cut ≤ τ < τ_cut + τ_ramp
     = 1                                  if τ < τ_cut

IM_frac(τ) = 1/L_max + (1 − 1/L_max) · r(τ)      // initial margin fraction
MM_frac(τ) = mm_base + (1 − mm_base) · r(τ)       // maintenance margin fraction
cap(τ)     = 1 / IM_frac(τ)                       // max leverage, goes L_max → 1
```

Requiring `1/L_max ≥ mm_base` guarantees `IM ≥ MM` at every point. At `τ_cut`, both fractions equal 100%: every position must be fully collateralized, so the 0/1 jump at resolution **cannot produce bad debt**.

### 7.2 Position math
- `shares = notional_open / side_price(entry)`, where `entry = mark ± open_spread`.
- `notional = shares · side_price(mark)`
- `pnl = shares · (side_price(mark) − entry)`; the worst case is `−shares·entry`.
- `borrow_fee = notional · (borrow_index_now − snapshot)`; `borrow_index` accrues `borrow_rate_bps` per hour, plus a skew term when `oi_yes ≠ oi_no`.

### 7.3 Margin account (cross-margin)
```
collateral = usdc_balance + Σ pledge_value_i · (1 − haircut_i)         // §8
equity     = collateral + Σ pnl_j − Σ borrow_fee_j
IM_req     = Σ notional_j · IM_frac_j(τ_j)
MM_req     = Σ notional_j · MM_frac_j(τ_j)
```
- **Open or increase:** requires `equity ≥ IM_req` after the change, `mark` inside `[p_band_lo, p_band_hi]`, and the market's open-interest and skew caps.
- **Over-levered** (`MM_req ≤ equity < IM_req`): the account can't open new positions or withdraw. If it stays over-levered for longer than `delever_grace`, the keeper calls `deleverage`, which reduces the largest decayed positions until `equity ≥ IM_req`.
- **Liquidatable** (`equity < MM_req`): see §7.4.

### 7.4 Liquidation order
1. Close positions at `mark`, starting with the highest MM contribution, charging `liq_penalty_bps`.
2. If the account is still unhealthy, seize pledges: sell tokens into the AMM, and force a cash-out on parlay tickets (§10.4).
3. The keeper earns `keeper_share` of the penalty; the rest goes to `InsuranceFund`.
4. Any remaining shortfall is covered first by `InsuranceFund`, then by `LiquidityVault` (socialized loss).

### 7.5 Counterparty
`LiquidityVault` takes the other side of every leveraged position. Per market:
`oi_side ≤ oi_cap_mult × (r_yes + r_no)` and `|oi_yes − oi_no| ≤ skew_cap`.

---

## 8. Cross-collateral haircuts

```
time_term(τ) = r(τ)                       // same decay progress as §7.1
vol_term(p)  = 4 · p · (1 − p)            // 1 at p = 0.5, 0 at the extremes

h_token(p, τ) = 1                                                      if τ < τ_cut
              = min(1, h_base + h_vol · vol_term(p) + h_time · time_term(τ))   otherwise

value_token  = amount · side_price(mark)
h_parlay     = min(1, h_parlay_base + max_i h_token(leg_i))
value_parlay = cash_out_value(ticket)     // §10.4
```

- `pledge_tokens` moves YES/NO tokens into the margin account's escrow ATA.
- `pledge_parlay` sets `ticket.pledged_to = margin`. A pledged ticket can only be cashed out through the margin account.
- Unpledging requires `equity ≥ IM_req` after the pledge is removed.

---

## 9. Risk parameters (defaults, all in `Config`)

| Param | Default | Param | Default |
|---|---|---|---|
| `L_max` | 10x | `mm_base` | 5% |
| `τ_ramp` | 48h | `τ_cut` | 6h |
| `twap_window` | 5 min | `max_dev` | 2% / update |
| `p_band_lo / hi` | 3% / 97% | `open_spread` | 0.3% |
| `borrow_rate` | 0.01% / h | `liq_penalty` | 2.5% |
| `keeper_share` | 40% | `delever_grace` | 15 min |
| `h_base / h_vol / h_time` | 10% / 20% / 70% | `h_parlay_base` | 30% |
| `amm_fee` | 1% | `oi_cap_mult` | 0.5x pool depth |
| `max_legs` | 5 | `leg_price_band` | 5%–95% |
| `parlay_edge` | 5% | `cashout_spread` | 2% |
| `max_payout_per_ticket` | 5,000 USDC | `max_exposure_per_market` | 10% of vault |
| `creator_bond` | 50 USDC | `min_seed_liquidity` | 100 USDC |
| `propose_window` | 24h | `dispute_window` | 24h |
| `dispute_bond` | 50 USDC | `vault_withdraw_cooldown` | 24h |

---

## 10. Parlays

### 10.1 `place_parlay(stake, legs)`
- `2 ≤ legs ≤ max_legs`; every leg's market is `Trading` with `τ ≥ τ_cut`.
- **Correlation guard:** no repeated market; no two legs sharing a non-empty `correlation_tag`.
- `entry_i = side_price(mark_i) + open_spread`, which must lie inside `leg_price_band`.
- `potential_payout = stake · (1 − parlay_edge) / Π entry_i`, capped at `max_payout_per_ticket`.
- The vault reserves `potential_payout − stake` and checks `max_exposure_per_market` for each leg.

### 10.2 Leg settlement (crank)
`settle_parlay_leg(ticket, i)` runs after leg i's market resolves: it sets the leg to `Won`, `Lost`, or `Void` (for an `Invalid` outcome, the leg is dropped and the payout recalculated without it).

### 10.3 Claim
- Any leg `Lost` → the ticket is dead and its reservation is released.
- All legs `Won`/`Void` → pay `potential_payout` (recomputed if any legs were voided).

### 10.4 Live cash-out
```
cur_i = 1 if Won · 0 if Lost · side_price(mark_i) if Open (Void legs drop out)
cash_out_value = stake · (1 − parlay_edge) · Π (cur_i / entry_i) · (1 − cashout_spread)
```
`cash_out_parlay` pays this from the vault and burns the ticket. The same function prices parlay pledges and forced cash-outs during liquidation.

---

## 11. Resolution

### 11.1 Feed markets
`resolve_feed_market(price_update)` is permissionless once `now ≥ expiry`:
- the update's feed id matches the market, `expiry ≤ publish_time ≤ expiry + max_publish_lag`, and the confidence interval is within `max_conf_bps`;
- the outcome is `cmp(price, strike)` → Yes/No; the market moves straight to `Resolved`.
- if no valid update has resolved it by `expiry + propose_window` (feed outage, confidence too wide), anyone can call `finalize_market`: the market resolves `Invalid` and the creator bond is **returned**, since an oracle failure isn't the creator's fault. Without this, positions, parlays and collateral would stay locked.

### 11.2 Creator markets
1. `propose_outcome`: only the creator, within `propose_window` after expiry → `Proposed`.
2. `dispute_outcome`: anyone, posting `dispute_bond`, within `dispute_window` → `Disputed`.
3. `arbitrate(outcome)`: `config.arbiter` only. The losing side's bond goes to the winner, minus an insurance cut.
4. `finalize_market`: after the dispute window with no dispute → `Resolved`.
5. If the creator never proposes → the market resolves `Invalid` and the creator bond is slashed.

### 11.3 Payouts
- Winning tokens redeem at 1 USDC each and losing ones at 0. On `Invalid`, both YES and NO redeem at 0.5.
- `settle_position` closes leveraged positions at the final price (1, 0, or 0.5).
- The creator bond is returned on clean resolution, and `HumanPass.open_markets_count` is decremented.

---

## 12. Instruction index

| Group | Instructions |
|---|---|
| Admin | `initialize_config`, `initialize_pools`, `update_config`, `set_paused` |
| Identity | `register_human` |
| Market | `create_market`, `add_liquidity`, `remove_liquidity`, `buy`, `sell`, `mint_set`, `redeem_set`, `update_twap` |
| Resolution | `resolve_feed_market`, `propose_outcome`, `dispute_outcome`, `arbitrate`, `finalize_market`, `redeem` |
| Vault | `vault_deposit`, `vault_request_withdraw`, `vault_withdraw` |
| Margin | `open_margin_account`, `deposit`, `withdraw`, `pledge_tokens`, `unpledge_tokens`, `pledge_parlay`, `unpledge_parlay` |
| Perps | `open_position`, `modify_position`, `close_position`, `accrue_borrow`, `deleverage`, `liquidate`, `liquidate_pledge_tokens`, `cover_shortfall`, `settle_position` |
| Parlay | `place_parlay`, `cash_out_parlay`, `settle_parlay_leg`, `claim_parlay`, `liquidate_pledge_parlay` |

### Events
`MarketCreated`, `Trade`, `TwapUpdated`, `PositionOpened`, `PositionModified`, `PositionClosed`, `Deleveraged`, `Liquidated`, `Pledged`, `Unpledged`, `ParlayPlaced`, `ParlayLegSettled`, `ParlayCashedOut`, `ParlayClaimed`, `OutcomeProposed`, `OutcomeDisputed`, `MarketResolved`, `VaultDeposit`, `VaultWithdraw`.

### Errors (selection)
`Paused`, `NotHuman`, `TooManyOpenMarkets`, `MarketNotTrading`, `PastCutoff`, `PriceOutOfBand`, `InsufficientMargin`, `ExceedsLeverageCap`, `OiCapExceeded`, `SkewCapExceeded`, `AccountHealthy`, `NotOverLevered`, `CorrelatedLegs`, `DuplicateLeg`, `TooManyLegs`, `PayoutCapExceeded`, `ExposureCapExceeded`, `TicketPledged`, `StaleOracle`, `OracleConfidence`, `WrongFeed`, `WindowClosed`, `Unauthorized`, `MathOverflow`.

---

## 13. Off-chain services

### 13.1 Verifier
- Open mode: `POST /pass { wallet }` → `{ signature, message, nullifier_hash, valid_until, verifier_pubkey }`, rate limited per IP.
- World ID mode: `POST /rp-context`, then `POST /verify { wallet, result }` (the IDKit 4 result) → the same response.
- Canonical attestation bytes are UTF-8 `wallet:nullifier_hash:valid_until` (Unix seconds); the ed25519 instruction and `register_human` must verify these exact bytes.
- It is stateless; the on-chain `HumanPass` PDA is what enforces uniqueness.

### 13.2 Keeper (one loop, several jobs)
| Job | Trigger |
|---|---|
| `update_twap` | every market, each `twap_window / 4` |
| `accrue_borrow` | every market with open interest, hourly |
| `deleverage` | over-levered accounts past `delever_grace` (found via the indexer) |
| `liquidate` | accounts with `equity < MM_req`, recomputed with SDK math |
| `resolve_feed_market` | feed markets at expiry: post a Pyth update, then resolve |
| `finalize_market` | creator markets whose dispute window has passed |
| `settle_position` / `settle_parlay_leg` | after each `MarketResolved` |

The keeper never trusts its own math for authorization; the program re-checks everything.

### 13.3 Indexer and read API
- Ingests Anchor events via Helius webhooks and writes them to Postgres/Supabase.
- Webhook deliveries are decoded from transaction `meta.logMessages` with the generated Anchor IDL; durable events are idempotent on `(signature, event_index)`.
- Tables: `markets`, `trades`, `price_points`, `positions`, `margin_accounts`, `pledges`, `parlays`, `parlay_legs`, `resolutions`, `vault_flows`.
- Endpoints (service routes are prefixed with `/api`):
  - `GET /api/markets`, `GET /api/markets/:id`, `GET /api/markets/:id/candles?tf=`
  - `GET /api/accounts/:owner` (positions and pledges; health remains pending until SDK account-health math is implemented)
  - `GET /api/parlays/:owner`, `GET /api/vault`, `GET /api/keeper/queue` (internal)
- Realtime: Supabase channels on `trades` and `price_points` drive the live decay chart and the cash-out meters.

### 13.4 Service contract status
- Shared request/response types live in `packages/sdk/src/contracts.ts`; Postgres schema and Helius ingestion live under `services/indexer/`.
- Helius sends raw transactions; the indexer decodes Anchor events using `target/idl/percsmarket.json`. The generated IDL must match the deployed program version.
- The current service scaffold projects markets, trades, marks, margin deposits, positions, pledges, parlays, resolutions, and vault flows. Account health and some aggregate vault exposure fields require the remaining on-chain events and SDK health math.
- Keeper jobs are durable and claimed with row locking. The transaction adapter is intentionally incomplete until each protocol instruction has an implemented IDL entry and validated account builder.

---

## 14. Repo layout

```
programs/percsmarket/src/
  lib.rs  constants.rs  errors.rs  events.rs
  state/        config.rs market.rs twap.rs margin.rs position.rs parlay.rs vault.rs human.rs
  math/         fixed.rs amm.rs decay.rs margin.rs haircut.rs parlay.rs
  instructions/ admin/ identity/ market/ resolution/ vault/ margin/ perps/ parlay/
packages/sdk/   pda.ts ix/ math/ (mirrors programs/percsmarket/src/math 1:1)
services/       verifier/ keeper/ indexer/
app/            Next.js frontend
tests/          integration (anchor/litesvm) + scenario tests
```

---

## 15. Test plan (must pass)

- **Math (Rust unit and property tests):** AMM invariant holds and rounding favors the pool; `IM ≥ MM` for every τ; `cap(τ_cut) == 1`; haircut ∈ [0, 1]; parlay cash-out ≤ potential payout.
- **No bad debt at resolution:** open a max-leverage position, step time through the ramp while the price walks, resolve against it, and assert vault loss ≤ 0 beyond what insurance covers.
- **TWAP manipulation:** a single spot trade of size X moves `mark` by at most `max_dev`.
- **Cross-collateral cascade:** pledge a parlay and tokens, crash one leg, liquidate, and check that the account ends healthy or fully closed with the shortfall accounted for.
- **Parlay lifecycle:** place → one leg wins → cash out (value checked against the TS math) → place again → one leg loses → claim fails.
- **Resolution paths:** feed with a stale or wrong feed is rejected; creator propose/dispute/arbitrate moves bonds correctly; an invalid market redeems at 0.5.
- **Identity:** a replayed attestation fails; a second wallet using the same nullifier fails.
- **SDK parity:** TS and Rust math agree on 10k random inputs.

---

## 16. Security checklist

- Every account is constrained with `has_one` / `seeds` / `owner`; no unchecked `AccountInfo` without a written justification.
- Every mint and token account is validated against `Config.usdc_mint` or the market's own mints.
- `remaining_accounts` are validated in order (key and owner) before use in health checks.
- Oracle checks: feed id, publish-time window, confidence; staleness rejected.
- No `unwrap()` and no float math on-chain; overflow → `MathOverflow`.
- Every state change that affects health re-checks health in the same instruction.
- Admin powers are limited to params, pausing and arbiter rotation; no instruction lets the admin move user funds.

## 17. Service notes

- API contracts are in `packages/sdk/src/contracts.ts`; the indexer migrations are in `services/indexer/migrations/`.
- The indexer decodes Anchor event logs against the generated IDL and persists events idempotently.
- The verifier signs the canonical attestation (§13.1): per wallet in open mode, or after World ID cloud verification in `worldid` mode.
- `services/Dockerfile` provides generic Bun service images. Configure secrets, database, RPC and the deployed program address, and ship the IDL that matches the deployed program.

## 18. Implementation decisions

The program implements every instruction in §12. Where the spec was silent or the code had to choose, this is what it does:

- **Program id:** `AEYmDZPNY6BwtZVJenpfpf3ctjYTGTsviQWNFNLSZqVi` (keypair at `target/deploy/`, never committed). The earlier placeholder decoded to 30 bytes and could not compile.
- **Token accounts:** program USDC lives in PDA token accounts owned by their state PDA: `["market_usdc", market]` (authority market), `["vault_usdc"]` (vault), `["insurance_usdc"]` (insurance), `["collateral_usdc"]` (config, shared by all margin accounts), `["escrow", margin, mint]` (margin, pledged tokens). YES/NO mints are `["yes"|"no", market]`. `initialize_pools` creates the vault, insurance fund and collateral account once.
- **AMM reserves are virtual:** the pool tracks `r_yes`/`r_no`; tokens are only minted to traders and LPs. The market's USDC always equals outstanding complete sets + LP fees + bonds.
- **AMM sell rounding (open question):** `x'` is the smaller root of the quadratic with the square root rounded **up**, so `x'` rounds down and `r_yes·r_no` never decreases; the fee is then taken from `x'` rounded up.
- **LP fees** accrue to a per-share accumulator (`acc_fee_per_share`, 1e12 scale), so late LPs can't take earlier fees. The creator's seed LP is locked until resolution.
- **Borrow index (open question):** `BORROW_SCALE = 1e12` = 100% of notional. Per second it grows by `rate_bps/10_000/3_600`, multiplied by `1 + |oi_yes − oi_no| / (oi_yes + oi_no)`, so the skewed book pays up to 2×.
- **New params:** `skew_cap_bps` (30% of pool depth), `max_open_markets` (3), `min_trading_window` (1h), `insurance_cut_bps` (10% of a forfeited bond), `max_publish_lag` (60s), `max_conf_bps` (1%). `l_max_bps` is `u32` (100_000 = 10x overflowed `u16`).
- **Debt:** a realized loss larger than the account's USDC becomes `MarginAccount.debt`, owed to the vault. Equity subtracts it; deposits, seized pledges and later gains repay it first.
- **Liquidation (§7.4) is split** to fit account limits: `liquidate` closes the largest-MM position with the penalty; once positions are gone, `liquidate_pledge_tokens` sells (or redeems) a pledged token and `liquidate_pledge_parlay` force-cashes a pledged ticket; `cover_shortfall` moves any remaining debt from insurance to the vault.
- **Deleverage grace:** the first `deleverage` call on an over-levered account stamps `over_levered_since`; the close happens on a call after `delever_grace`. Any successful IM check resets the stamp.
- **Pledged tickets** must be unpledged (subject to an IM check) before a voluntary cash-out or claim.
- **Parlay exposure** is added to every leg market at placement and released as each leg settles, including legs of tickets that were already cashed out. Tickets are never closed, so they remain as history.
- **Attestation bytes:** `"{wallet}:0x{64 lowercase hex}:{valid_until}"`. The verifier zero-pads the nullifier, and `register_human` rebuilds the string from the 32-byte nullifier.
- **Pyth:** `PriceUpdateV2` is decoded directly (owner = receiver program, discriminator, `Full` verification only), and the update's exponent must equal the market's.
- **IDL:** `scripts/build-idl.sh` builds it with cargo alone and copies it to `packages/sdk/src/idl/` (`@percsmarket/sdk/idl`), which the indexer and keeper import.
- **Keeper queue:** only queued jobs are unique per `(kind, target)`; finished jobs are deleted; failures re-queue with backoff, up to 8 attempts.

Still open: `resolve_feed_market` in the keeper (posting a Pyth update from Hermes first), and LiteSVM scenario tests against the compiled program.

## 19. CoinGecko long-tail markets (off-chain only)

No program, account or on-chain math changes. Everything is in the app and SDK:

- **Data:** Next.js route handlers under `app/src/app/api/cg/*` call the CoinGecko Pro API with the server-only `COINGECKO_API_KEY` (header `x-cg-pro-api-key`). Responses are cached in memory (60 s prices, 10 min history, 24 h for settled price-at-expiry points), concurrent identical requests share one upstream call, and errors map to `NO_KEY` 503, `UNAUTHORIZED` 502, `RATE_LIMITED` 429, `NOT_FOUND` 404, `TIMEOUT` 504.
- **Reference format:** long-tail markets are `MarketKind::Creator`. Their question's `resolutionSource` holds `CoinGecko v1 · coin:<id> · <cmp> <strike> USD` or `CoinGecko v1 · solana:<mint> · pool:<pool> · <cmp> <strike> USD` (`packages/sdk/src/reference.ts`). The question schema, `canonicalQuestion` and `questionHash` are unchanged, so the indexer needs no update and existing hashes stay the same.
- **Price at expiry:**
  - Coins: the first `market_chart/range` point with `t ≥ expiry` (5-minutely within the last day, hourly before that).
  - On-chain tokens: the open of the first minute candle starting at or after expiry in the **pinned pool** (falls back to hourly candles).
  - This is evidence for `propose_outcome` and disputes. The creator still proposes and the arbiter still arbitrates (§11.2).
- **Model** (`packages/sdk/src/model/`, floats, not mirrored on chain): annualized realized volatility from log returns, `P(S_T ≥ K) = N((ln(S/K) − σ²T/2)/(σ√T))`.
- **Risk tiers:** `risk.ts` holds named thresholds that cap the leverage slider at 3x or 1x in the UI. The on-chain cap is still `cap(τ)` from §7.1.

