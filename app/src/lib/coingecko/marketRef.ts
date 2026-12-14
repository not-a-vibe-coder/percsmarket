/**
 * Which CoinGecko series models a market, if any:
 * - long-tail markets: the CoinGecko v1 reference in `resolutionSource`;
 * - Pyth feed markets: the CoinGecko coin for the same asset (model only;
 *   these still resolve from Pyth).
 * Anything else returns null and the page stays a plain creator market.
 */
import { parseCgReference, type CgReference, type QuestionMeta, type RefCmp } from "@percsmarket/sdk";
import type { MarketView } from "@/lib/chain/decode";
import { FEEDS } from "@/lib/markets";
import type { CgSubject } from "./useInsight";

/** Pyth feed symbol → CoinGecko coin id. */
const FEED_COIN: Record<(typeof FEEDS)[number]["symbol"], string> = { "SOL/USD": "solana", "BTC/USD": "bitcoin", "ETH/USD": "ethereum" };

export interface MarketModelRef {
  subject: CgSubject;
  strike: number;
  cmp: RefCmp;
  /** "reference" = resolves from CoinGecko; "pyth" = model only, resolves from Pyth. */
  origin: "reference" | "pyth";
  reference: CgReference | null;
}

export function marketModelRef(m: MarketView, q: QuestionMeta | null | undefined): MarketModelRef | null {
  if (m.kind === "creator") {
    const r = parseCgReference(q?.resolutionSource);
    if (!r) return null;
    return { subject: r.kind === "coin" ? { kind: "coin", id: r.id } : { kind: "onchain_token", address: r.address, pool: r.pool }, strike: r.strike, cmp: r.cmp, origin: "reference", reference: r };
  }
  if (!m.feed) return null;
  const feed = FEEDS.find((f) => f.id === m.feed!.feedId);
  if (!feed) return null;
  const strike = Number(m.feed.strike) * 10 ** m.feed.expo;
  if (!(strike > 0)) return null;
  return { subject: { kind: "coin", id: FEED_COIN[feed.symbol] }, strike, cmp: m.feed.cmp, origin: "pyth", reference: null };
}

/** YES/NO implied by a price under the market's comparison. */
export function impliedOutcome(priceUsd: number, strike: number, cmp: RefCmp): "yes" | "no" {
  const hit = cmp === "gt" ? priceUsd > strike : cmp === "gte" ? priceUsd >= strike : cmp === "lt" ? priceUsd < strike : priceUsd <= strike;
  return hit ? "yes" : "no";
}
