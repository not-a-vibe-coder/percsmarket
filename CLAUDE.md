# CLAUDE.md — Percsmarket

Read this file first in every session. Read `OVERVIEW.md` for the product and `BACKEND.md` for the spec; **`BACKEND.md` is the source of truth** for all math, accounts and instructions. If something you're asked to do contradicts it, stop and ask. Don't silently diverge.

---

## 1. What this project is

Percsmarket is a Solana launchpad for prediction markets with:
- leveraged positions whose **leverage cap decays to 1x before resolution**
- **cross-collateral**: YES/NO tokens and parlay tickets can be pledged as margin
- **parlays** with **live cash-out**
- market creation via a **creator pass**: open by default (bond + seed liquidity + open-markets cap), World ID optional (`CREATOR_PASS_MODE=worldid`); Solflare is the default wallet

---

## 2. Stack

| Area | Tech |
|---|---|
| On-chain | Rust, Anchor, SPL Token, Pyth pull oracle |
| Frontend | Next.js (App Router), React, TypeScript, Tailwind, GSAP, Solana wallet adapter (Solflare first) |
| Services | TypeScript: Hono (verifier), keeper, indexer |
| Data | Supabase (Postgres + realtime), Helius webhooks/RPC |
| Tests | Rust unit/property tests, LiteSVM/Anchor TS integration tests |

Development happens on both Windows (PowerShell) and macOS. When giving shell commands, use ones that work in both or give both versions.

---

## 3. Repo map

```
programs/percsmarket/  Anchor program (state/, math/, instructions/)
packages/sdk/         PDA helpers, ix builders, TS mirror of on-chain math
services/             verifier/ keeper/ indexer/
app/                  Next.js frontend
tests/                integration and scenario tests
```

---

## 4. On-chain rules (non-negotiable)

- **Fixed point only:** prices use `PRICE_SCALE = 1_000_000`; USDC has 6 decimals; ratios are in bps. No floats.
- **Checked math:** use `checked_*` with `u128` intermediates; on overflow, return `PercsmarketError::MathOverflow`. No `unwrap()`/`expect()` in program code.
- **Rounding favors the protocol:** round down what users receive and round up what they owe.
- **Math lives in `math/`** as pure functions with unit tests. Instructions only load accounts, call math, mutate state and emit events.
- **Mirror the math in the SDK:** any change to `programs/percsmarket/src/math/*` must be reflected in `packages/sdk/math/*` in the same commit, and the parity test must still pass.
- **Account validation:** use `seeds`/`bump`/`has_one`/`owner` constraints everywhere. Any `UncheckedAccount` needs a `/// CHECK:` comment explaining why it's safe.
- **`remaining_accounts`:** validate key, owner and order before using them in health checks; follow the order specified in BACKEND.md §3.
- **Health:** every instruction that can lower account health must re-check it before returning.
- **Oracle:** always check feed id, publish-time window and confidence. Never use spot AMM price for PnL; use `mark` (TWAP).
- **Events:** every state change emits its event from BACKEND.md §12, because the indexer depends on them.
- **Params:** risk numbers come from `Config`, never hard-coded in instructions.
- **No admin path to user funds.** Never add one, even "temporarily".

## 5. Frontend rules

- **Aesthetic:** dark, cinematic UI: animated aurora blob background (violet/pink/cyan/amber) plus grain and vignette.
- **Glass panels:** `rgba(255,255,255,.06)` fill, `backdrop-filter: blur(12px) saturate(140%)`, 0.5px border, inset top specular line. No heavy blur, no solid fills, no rigid boxy shapes.
- **Type:** Bricolage Grotesque for display text, JetBrains Mono for all numbers, prices, odds and addresses.
- **Signature components** (build them carefully, they are the demo):
  - `DecayChart`: leverage cap over time with a live "now" marker, sitting under the leverage slider.
  - `ParlaySlip`: stacked glass leg cards, animated combined odds, pulsing live cash-out meter.
  - `CollateralStack`: layered bars for USDC, pledged tokens and parlays, with the haircut shown as a frosted segment.
- Every number shown in the UI is computed with `packages/sdk/math`. Never re-implement formulas in components.
- Write blocked states clearly (e.g. "Leverage cap is 1x within 6h of expiry"). Don't just disable buttons silently.
- Optimistic UI is fine for trades; always reconcile with on-chain state afterwards.

## 6. Services rules

- The keeper is permissionless and untrusted: the program re-checks everything. Keeper bugs may waste fees but must never move funds incorrectly.
- The verifier is stateless. Keep its signing key out of the repo, in env only.
- Indexer writes must be idempotent, keyed by `(signature, event_index)`.

## 7. Testing expectations

- New math → unit tests plus at least one property test.
- New instruction → an integration test covering the happy path and the main failure.
- These scenario tests in BACKEND.md §15 must always pass: no bad debt at resolution, TWAP manipulation bound, cross-collateral cascade, parlay lifecycle, resolution paths, identity replay, SDK parity.
- Run the relevant tests before saying something works. If you couldn't run them, say so.

## 8. Git workflow

- **Commit per feature:** one coherent feature or fix per commit, e.g. `feat(perps): decay-based IM/MM`, `fix(amm): round sell output down`. Use the conventional-commit prefixes `feat|fix|refactor|test|chore|docs` with a scope.
- **Author:** commits are authored as the repo owner, **Pascal Chukwu <chukwupascal20@gmail.com>**. Use the existing git config; don't override it.
- **No `Co-Authored-By` trailers** and no AI attribution lines in commit messages or PR descriptions.
- Never commit `.env*`, keypairs (`*.json` wallets), or the verifier signing key.
- Don't push or open PRs unless asked.

## 9. How to work in this repo

- Before a non-trivial change, state the plan in a few lines: which files change and which tests prove it.
- Prefer small, reviewable diffs. Don't reformat files you aren't otherwise changing.
- When the spec is ambiguous, list the options with tradeoffs and ask. Don't invent new mechanics.
- When you discover the spec is wrong, propose an edit to `BACKEND.md` alongside the code change.
- **Out of scope:** conditional markets, narrative mode, accuracy-based leverage, a governance token. Don't build them unless asked.
- At the end of a session, append a short handoff note to `HANDOFF.md`: what changed, what's half-done, what's next, and any open questions.
