import { describe, expect, test } from "bun:test";
import { leverageGuard } from "../src/components/trade/RiskCard";
import type { CgInsight } from "../src/lib/coingecko/useInsight";

const NOW = 1_800_000_000;
const data: CgInsight = {
  subject: { kind: "onchain_token", address: "M", pool: "P" },
  name: "Tok", symbol: "TOK", image: null, priceUsd: 0.01, fetchedAt: NOW,
  liquidityUsd: 5e6, volume24hUsd: 2e6, marketCapUsd: 1e8, fdvUsd: 2e8, poolName: "TOK / SOL", poolCreatedAt: NOW - 400 * 86_400,
  vol: { sigma: 0.9, returns: 600, periodSec: 3600, from: 0, to: 1 }, volSource: "pool:ohlcv/hour", volError: null,
};

describe("leverage guard (UI only)", () => {
  test("held at 3x while loading or when CoinGecko fails", () => {
    expect(leverageGuard({ data: null, loading: true, volLoading: true, error: null }, NOW)).toEqual({ cap: 3, reason: "Loading CoinGecko risk data" });
    expect(leverageGuard({ data: null, loading: false, volLoading: true, error: "rate limit" }, NOW)?.cap).toBe(3);
    expect(leverageGuard({ data, loading: false, volLoading: true, error: null }, NOW)?.cap).toBe(3);
  });

  test("healthy data → no app cap; thin pool → 1x with the reason", () => {
    expect(leverageGuard({ data, loading: false, volLoading: false, error: null }, NOW)).toBeNull();
    expect(leverageGuard({ data: { ...data, liquidityUsd: 20_000 }, loading: false, volLoading: false, error: null }, NOW)).toEqual({ cap: 1, reason: "Very thin pool liquidity ($20k)" });
  });
});
