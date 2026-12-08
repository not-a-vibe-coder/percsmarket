/** Market display helpers: titles, categories, accent colours, phase labels. */
import type { QuestionMeta } from "@percsmarket/sdk";
import { CATEGORIES, type Category } from "@/content/categories";
import type { MarketView } from "./chain/decode";

/** Pyth feeds the keeper can resolve for free (sponsored accounts on devnet + mainnet). */
export const FEEDS = [
  { symbol: "SOL/USD", id: "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d", expo: -8 },
  { symbol: "BTC/USD", id: "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43", expo: -8 },
  { symbol: "ETH/USD", id: "ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace", expo: -8 },
] as const;

export const feedSymbol = (id: string) => FEEDS.find((f) => f.id === id)?.symbol ?? `feed ${id.slice(0, 6)}…`;

const CMP = { gt: ">", gte: "≥", lt: "<", lte: "≤" } as const;

export function strikeText(strike: bigint, expo: number) {
  const v = Number(strike) * 10 ** expo;
  return `$${v.toLocaleString("en-US", { maximumFractionDigits: v < 10 ? 4 : 2 })}`;
}

export function marketTitle(m: MarketView, q: QuestionMeta | null | undefined) {
  if (q?.title) return q.title;
  if (m.feed) {
    const when = new Date(m.expiry * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
    return `${feedSymbol(m.feed.feedId)} ${CMP[m.feed.cmp]} ${strikeText(m.feed.strike, m.feed.expo)} at ${when}?`;
  }
  return `Market ${m.address.slice(0, 6)}…`;
}

export function marketCategory(m: MarketView, q: QuestionMeta | null | undefined): Category {
  const id = q?.category ?? (m.kind === "feed" ? "crypto" : "culture");
  return CATEGORIES.find((c) => c.id === id) ?? CATEGORIES[0]!;
}

export function statusLabel(m: MarketView, now: number) {
  if (m.status === "resolved") return m.outcome === "invalid" ? "Resolved · Invalid" : `Resolved · ${m.outcome?.toUpperCase()}`;
  if (m.status === "proposed") return "Outcome proposed";
  if (m.status === "disputed") return "Disputed";
  if (m.status === "expired" || now >= m.expiry) return "Awaiting resolution";
  return "Trading";
}

export const isTrading = (m: MarketView, now: number) => m.status === "trading" && now < m.expiry;
