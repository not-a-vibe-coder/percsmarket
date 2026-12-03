import type { Category } from "./categories";

/**
 * Preview markets for the landing page only. Prices are illustrative, not
 * live: real markets come from the indexer read API (BACKEND.md §13.3) once
 * it ships. Prices are YES probabilities in PRICE_SCALE units (1_000_000 = 1).
 */
export interface PreviewMarket {
  id: string;
  category: Category["id"];
  question: string;
  /** Short form for coins and tickets. */
  short: string;
  kind: "feed" | "creator";
  yes: number;
  expiresInHours: number;
  volume: number;
}

export const PREVIEW_MARKETS: readonly PreviewMarket[] = [
  { id: "sol-300", category: "crypto", question: "SOL above $300 on Jan 1, 2027 00:00 UTC?", short: "SOL > $300", kind: "feed", yes: 620_000, expiresInHours: 680, volume: 412_800 },
  { id: "btc-150", category: "crypto", question: "BTC above $150k by end of Q1 2027?", short: "BTC > $150k", kind: "feed", yes: 410_000, expiresInHours: 2_810, volume: 1_204_300 },
  { id: "eth-flip", category: "crypto", question: "ETH/BTC above 0.05 on Mar 1, 2027?", short: "ETH/BTC > .05", kind: "feed", yes: 180_000, expiresInHours: 2_110, volume: 96_400 },
  { id: "senate", category: "politics", question: "Will the budget bill pass the Senate this session?", short: "Bill passes", kind: "creator", yes: 540_000, expiresInHours: 1_240, volume: 318_900 },
  { id: "turnout", category: "politics", question: "Will voter turnout exceed 60% in the spring election?", short: "Turnout > 60%", kind: "creator", yes: 470_000, expiresInHours: 3_400, volume: 141_000 },
  { id: "final", category: "sports", question: "Will the home side win the cup final?", short: "Home wins final", kind: "creator", yes: 560_000, expiresInHours: 190, volume: 520_700 },
  { id: "mvp", category: "sports", question: "Will a rookie win season MVP?", short: "Rookie MVP", kind: "creator", yes: 120_000, expiresInHours: 4_300, volume: 77_500 },
  { id: "album", category: "culture", question: "Will the surprise album debut at #1?", short: "Album #1", kind: "creator", yes: 690_000, expiresInHours: 300, volume: 88_200 },
  { id: "film", category: "culture", question: "Will the festival opener gross $100M worldwide?", short: "Film > $100M", kind: "creator", yes: 350_000, expiresInHours: 1_900, volume: 64_900 },
] as const;

export const FEATURED: Record<Category["id"], string> = {
  crypto: "sol-300",
  politics: "senate",
  sports: "final",
  culture: "album",
};

export const marketById = (id: string) => PREVIEW_MARKETS.find((m) => m.id === id)!;
