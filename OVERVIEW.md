# Percsmarket — Overview

> **Track:** Solana — Perps & Prediction Markets
> **Judges:** Phoenix · World · Solflare

**One-liner:** A launchpad for prediction markets where every belief you hold is capital. You can trade it with leverage, use it as collateral, stack it into parlays and cash it out live.

---

## 1. The problem

- **Prediction markets give you no capital efficiency.** A YES position just sits there until the market resolves. You can't borrow against it, combine it or lever it.
- **Leverage on binary outcomes is broken.** When a market resolves, its price jumps to 0 or 1 in one step. Any leveraged position on the losing side blows past its margin, which leaves the venue with bad debt. That's why nobody offers real leverage on prediction markets.
- **Launching a market is either gated or spammy.** On curated venues, only the team can list markets. On permissionless ones, anyone can, so junk and sybil markets pile up.

## 2. The solution

Percsmarket is a permissionless launchpad for YES/NO markets, with a trading layer built on top:

| Layer | What it does |
|---|---|
| **Launch** | Anyone with a wallet creates a market in seconds by posting a bond and seed liquidity. It starts trading immediately on an automated market maker (AMM) seeded with the creator's liquidity. |
| **Leverage** | Long or short any market with leverage. The **maximum leverage decays to 1x as resolution approaches**, so the 0/1 jump can never create bad debt. |
| **Cross-collateral** | Use open positions in one market as collateral for positions in other markets, with haircuts based on risk. |
| **Parlays** | Combine legs from several markets into one ticket. You can **cash out live** at any time, priced from the legs' current odds. |
| **Collateral loop** | Because a live parlay always has a price, it can itself serve as collateral. |

**Pitch line:** *"Every belief you hold is capital: stack it, use it as collateral, cash it out live."*

## 3. Core features

### 3.1 Market launchpad
- Creating a market takes a **creator pass** (`HumanPass`). In the default open mode the verifier issues one per wallet in one click, signed together with the launch; spam protection is the bond, the seed liquidity and the open-markets cap per pass. World ID passes (one human, one pass) remain available as `CREATOR_PASS_MODE=worldid`.
- The creator posts a **creator bond** plus **seed liquidity**.
- Two kinds of market:
  - **Feed markets** resolve themselves from a Pyth price feed, e.g. "SOL > $300 at 2027-01-01 00:00 UTC". Anyone can trigger resolution.
  - **Creator markets** are resolved by the creator, followed by a **dispute window**. Anyone can dispute by posting a bond, and the dispute goes to arbitration. If the creator lied, their bond is slashed.
- Each market mints two SPL tokens, YES and NO. Trading them directly is **spot**: no leverage, no liquidation.

### 3.2 Leveraged positions with decay
- Open a long YES or long NO position with USDC margin, at up to `L_max` leverage.
- **Leverage cap that decays:** the cap stays at `L_max` until the ramp window, falls linearly to 1x, and stays at 1x through the final cutoff before expiry.
- When a position is above the current cap, the owner must top up margin; otherwise a keeper partially closes it.
- PnL is marked against a **TWAP** of the market's AMM price with a cap on how far it can move per update, so nobody can push the price to trigger liquidations.
- Liquidity providers (LPs) fund a **liquidity vault** that takes the other side of leveraged trades, with a cap on open interest per market.

### 3.3 Cross-collateral
- Each user has one **margin account**. It holds USDC plus pledged positions: YES/NO tokens and parlay tickets.
- Pledged assets count at `value × (1 − haircut)`. The haircut grows:
  - when the probability is near 50%, because those positions are the most volatile
  - as resolution approaches, reaching 100% inside the final cutoff
- If the margin account becomes unhealthy, pledged assets are seized and sold back into their AMMs.

### 3.4 Parlays
- A ticket has 2–5 legs from different markets. Payout = stake ÷ product of entry prices, minus the vault's edge.
- The **counterparty** is a parlay vault funded by LPs, with a maximum payout per ticket and exposure caps per market.
- The **correlation guard** blocks two legs from the same market and any market pairs tagged as correlated.
- Parlays carry **no extra leverage**; multiplying the odds already acts as leverage.
- **Live cash-out:** `stake × Π(current_i / entry_i) × (1 − spread)`.
- Every leg resolves independently. One losing leg kills the ticket, and once all legs win, the ticket pays out.

### 3.5 The collateral loop
A live parlay always has a cash-out value, so it can be pledged into the margin account with a heavy haircut. You end up with predictions backing positions that back further predictions, all priced live.

### 3.6 Long-tail markets (CoinGecko)
Pyth only covers a handful of assets. With CoinGecko data, anyone can open a price market on **any Solana token** (or any listed coin):
- **Search and pick:** pick a token; on-chain tokens are pinned to one pool.
- **Strike and fair odds:** the app suggests strikes from realized volatility and shows the model's fair odds before launch.
- **On the market page:** the model's odds sit next to the pool price, with a risk card (liquidity, volume, volatility, valuation, pool age) that caps leverage in the UI for thin or volatile tokens.
- **Resolution:** these are creator-resolved markets. After expiry, the app shows the CoinGecko price at expiry as evidence for both the creator's proposal and any dispute.

Details in the README's "Long Tail × CoinGecko" section.

## 4. User flows

1. **Create:** connect Solflare → fill in the market form (question, type, expiry, feed or creator) → post a 50 USDC bond and 100 USDC seed liquidity (the creator pass is issued in the same signature) → the market goes live.
2. **Trade spot:** buy YES or NO from the AMM and hold until resolution or sell any time.
3. **Trade with leverage:** choose a side and leverage (the slider is capped by the live decay curve) → post margin → watch your health and the shrinking cap.
4. **Use as collateral:** pledge YES/NO tokens or parlay tickets into the margin account → borrowing power goes up → open more positions.
5. **Parlay:** add legs to a slip → see the combined odds → place the bet → a live cash-out meter on the ticket.
6. **Resolve and claim:** feed markets resolve permissionlessly; creator markets go through proposal → dispute window → finalization → claim.

## 5. Judge alignment

| Judge | Where they'll notice it |
|---|---|
| **Phoenix** | Proper perps mechanics: margin, liquidation, open-interest caps, TWAP marking, and above all leverage decay as the fix for binary-outcome bad debt. |
| **World** | World ID creator passes (one human, one pass) are built in and can be switched back on with `CREATOR_PASS_MODE=worldid`; the default is open, bonded launches. |
| **Solflare** | Solflare is the default wallet in the flows. YES/NO tokens and parlay tickets show up cleanly as wallet assets. |

## 6. High-level architecture

```mermaid
flowchart LR
  U[User - Solflare] --> FE[Next.js frontend]
  FE -->|tx| P[Anchor program: percsmarket]
  FE -->|wallet, or World ID proof| V[Verifier service]
  V -->|ed25519 attestation| FE
  P --> PY[(Pyth price feeds)]
  K[Keeper service] -->|crank: TWAP, deleverage, liquidate, resolve, settle parlays| P
  I[Indexer - Helius webhooks] --> DB[(Postgres / Supabase)]
  P -. events .-> I
  FE -->|read API| DB
```

Details in [`BACKEND.md`](./BACKEND.md).

## 7. Frontend and design direction

- Dark, cinematic UI: aurora blob background, grain and vignette, Liquid Glass panels.
- **Signature visuals:**
  - **Decay curve:** a live chart under the leverage slider showing the cap shrinking toward expiry, with a dot at the current moment.
  - **Parlay slip:** stacked glass cards per leg; the combined odds animate as legs are added, and the cash-out meter pulses with live prices.
  - **Collateral stack:** the margin account drawn as layered glass bars (USDC, pledged positions, parlays), with the haircut shown as a frosted portion of each.
- Typography: Bricolage Grotesque for display text, JetBrains Mono for numbers, odds and prices.

## 8. Explicitly out of scope (for now)

- Conditional/child markets
- A "narrative mode" position that settles before resolution
- Leverage earned by accuracy (reputation-weighted leverage)
- A governance token

## 9. Open questions

- Whether the accuracy-score feature returns later; it would plug in naturally as a haircut and leverage multiplier.
- Who arbitrates disputes in v1: a team multisig, or an optimistic oracle later.
- Whether the LP vault and the parlay vault should be one pool or two separate ones.
