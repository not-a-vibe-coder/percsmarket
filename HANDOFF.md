# Handoff log

Append a short note at the end of each session: what changed, what's half-done, what's next, open questions.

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
