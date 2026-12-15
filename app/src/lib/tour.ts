/**
 * First-visit guided tours. Each step points at a stable `data-tour="…"` attribute; a step whose
 * target isn't on screen (no wallet, wrong tab, data not loaded) is skipped. Completion is kept
 * per tour in localStorage.
 */
export type TourId = "app" | "market" | "create";

export interface TourStep {
  /** data-tour values, tried in order; the first visible one is spotlit. */
  targets: string[];
  title: string;
  body: string;
}

export const TOURS: Record<TourId, TourStep[]> = {
  app: [
    { targets: ["markets-list"], title: "Every live market", body: "Each card is a YES/NO question that resolves on a date. Filter by status or category above, or search by name." },
    { targets: ["market-card"], title: "A market card", body: "The big number is the chance of YES the market is pricing right now. Tap the card to trade, or + to add it to a parlay." },
    { targets: ["faucet"], title: "Free test USDC", body: "This is devnet money for trying things out. Claim some here whenever your balance runs low." },
    { targets: ["wallet"], title: "Your wallet", body: "Connect Solflare or another Solana wallet. Your address and balance live here once you're in." },
    { targets: ["nav-portfolio", "menu"], title: "Portfolio", body: "Positions, shares, pledged collateral and parlay tickets, plus your margin account's health. On phones it's in the menu." },
    { targets: ["nav-create", "menu"], title: "Create a market", body: "Ask your own question on any Solana token. Post a bond and seed the pool, and you earn fees on every trade. On phones it's in the menu." },
  ],
  market: [
    { targets: ["odds"], title: "Prices are odds", body: "YES at 62% costs $0.62 a share and pays $1 if YES wins, so the price is the market's chance. NO costs the rest." },
    { targets: ["trade-modes"], title: "Buy vs Sell", body: "Buy shares of YES or NO. Sell only sells shares you already hold. To bet against YES, buy NO." },
    { targets: ["tab-leverage"], title: "Leverage", body: "Open a leveraged YES or NO position from your margin account. The cap shrinks as expiry nears, reaching 1x." },
    { targets: ["decay-chart"], title: "The decay chart", body: "This is the leverage cap over time, with a marker at now. Close to expiry it reaches 1x, so late bets can't be levered." },
    { targets: ["risk-card"], title: "Risk card", body: "Liquidity, volatility and market cap from CoinGecko, so you can judge how wild the underlying token is." },
    { targets: ["fair-odds"], title: "Fair odds vs the market", body: "A volatility model's chance of YES next to the market's. A big gap means one of them is wrong, which is your edge or your warning." },
    { targets: ["strike-chart"], title: "Price vs strike", body: "The token's CoinGecko candles against the strike line, with the expiry marked. It shows how far the price has to move." },
    { targets: ["parlay-add"], title: "Add to a parlay", body: "Stack this market with others into one ticket. The odds multiply and you can cash out live before the legs resolve." },
    { targets: ["resolution"], title: "How it resolves", body: "Where the outcome comes from and what happens at expiry. Winning shares redeem for $1 each." },
  ],
  create: [
    { targets: ["creator-pass"], title: "Creator pass", body: "One click writes a pass to your wallet that allows up to 3 open markets at a time. Launching gets it in the same signature if you skip this." },
    { targets: ["token-search"], title: "Pick any token", body: "Search by name, symbol or mint. Prices, pools and volatility come from CoinGecko." },
    { targets: ["strikes"], title: "Suggested strikes and fair odds", body: "Strikes come with the model's chance the price ends above them. Pick one, and the fair odds below set the market's opening price." },
    { targets: ["expiry"], title: "Expiry", body: "When the question is settled. It must be at least 15 minutes out, and leverage on it decays to 1x as this time nears." },
    { targets: ["seed"], title: "Bond and seed liquidity", body: "The seed is the pool you provide. You earn fees on every trade but don't get YES/NO shares for it. The bond comes back when the market resolves honestly." },
  ],
};

export function tourForPath(path: string): TourId | null {
  if (path === "/markets") return "app";
  if (/^\/markets\/[^/]+$/.test(path)) return "market";
  if (path === "/create") return "create";
  return null;
}

const key = (id: TourId) => `pm:tour:${id}:v1`;

export function tourDone(id: TourId): boolean {
  try {
    return localStorage.getItem(key(id)) === "done";
  } catch {
    return false;
  }
}

export function markTourDone(id: TourId) {
  try {
    localStorage.setItem(key(id), "done");
  } catch {
    // private mode or storage full: the tour may show again, which is harmless
  }
}

/** Ask the tour host to (re)play the tour for the current page. */
export const startTour = () => window.dispatchEvent(new Event("pm:start-tour"));

/** Next index from `from` (exclusive) in direction `dir` whose step has a visible target. */
export function nextVisible(steps: TourStep[], from: number, dir: 1 | -1, isVisible: (s: TourStep) => boolean): number {
  for (let i = from + dir; i >= 0 && i < steps.length; i += dir) if (isVisible(steps[i]!)) return i;
  return -1;
}
