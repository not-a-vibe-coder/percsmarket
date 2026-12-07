# Handoff log

Append a short note at the end of each session: what changed, what's half-done, what's next, open questions.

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
