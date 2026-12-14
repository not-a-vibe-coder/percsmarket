import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { clearCgCache } from "../src/lib/coingecko/client";
import { parsePrefill, prefillHref, suggestedHours } from "../src/lib/coingecko/prefill";
import { trending } from "../src/lib/coingecko/service";
import type { TrendCard } from "../src/lib/coingecko/types";

const MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const POOL = "6UmmUiYoBjSrhakAobJw8BvkmJtDVxaeBtbt7rxWo1mg";
const NOW = 1_800_000_000;
const realFetch = globalThis.fetch;

function mock(routes: Array<[string, number, unknown]>) {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const hit = routes.find(([f]) => String(input).includes(f));
    return new Response(JSON.stringify(hit?.[2] ?? {}), { status: hit?.[1] ?? 404 });
  }) as typeof fetch;
}
beforeEach(() => (clearCgCache(), (process.env.COINGECKO_API_KEY = "k")));
afterEach(() => (globalThis.fetch = realFetch));

const pools = (addr: string, created: string) => ({
  data: [
    { attributes: { address: addr, name: "BONK / SOL", base_token_price_usd: "0.0000187", price_change_percentage: { h24: "-3.5" }, reserve_in_usd: "180000.5", pool_created_at: created }, relationships: { base_token: { data: { id: `solana_${MINT}`, type: "token" } } } },
    { attributes: { address: "Dup1111111111111111111111111111111", name: "BONK / USDC", base_token_price_usd: "0.0000188" }, relationships: { base_token: { data: { id: `solana_${MINT}`, type: "token" } } } },
  ],
  included: [{ id: `solana_${MINT}`, type: "token", attributes: { address: MINT, name: "Bonk", symbol: "Bonk", image_url: "https://x/b.png", coingecko_coin_id: "bonk" } }],
});

describe("trending", () => {
  test("parses trending coins and Solana pools; one card per token", async () => {
    mock([
      ["/search/trending", 200, { coins: [{ item: { id: "bonk", name: "Bonk", symbol: "bonk", small: "s.png", data: { price: 0.0000187, price_change_percentage_24h: { usd: 4.2, btc: 1 } } } }] }],
      ["/trending_pools", 200, pools(POOL, "2024-01-01T00:00:00Z")],
      ["/new_pools", 200, pools(POOL, "2027-01-15T00:00:00Z")],
    ]);
    const t = await trending();
    expect(t.failed).toEqual([]);
    expect(t.coins[0]).toMatchObject({ kind: "coin", id: "bonk", symbol: "BONK", priceUsd: 0.0000187, change24hPct: 4.2, liquidityUsd: null });
    expect(t.trendingPools).toHaveLength(1);
    expect(t.trendingPools[0]).toMatchObject({ kind: "onchain_token", address: MINT, pool: POOL, id: "bonk", priceUsd: 0.0000187, change24hPct: -3.5, liquidityUsd: 180000.5 });
  });

  test("a failed section is reported, the others still load", async () => {
    mock([["/search/trending", 429, {}], ["/trending_pools", 200, pools(POOL, "2024-01-01T00:00:00Z")], ["/new_pools", 200, { data: [] }]]);
    const t = await trending();
    expect(t.failed).toEqual(["coins"]);
    expect(t.trendingPools).toHaveLength(1);
  });
});

describe("Make a market links", () => {
  const pool: TrendCard = { kind: "onchain_token", id: null, address: MINT, pool: POOL, poolName: "BONK / SOL", name: "Bonk", symbol: "BONK", image: null, priceUsd: 1, change24hPct: 0, liquidityUsd: 1, createdAt: NOW - 3600 };
  const coin: TrendCard = { ...pool, kind: "coin", id: "bonk", address: null, pool: null, createdAt: null };

  test("expiry: 24h for new pools, 72h for older pools, a week for coins", () => {
    expect(suggestedHours(pool, NOW)).toBe(24);
    expect(suggestedHours({ ...pool, createdAt: NOW - 30 * 86400 }, NOW)).toBe(72);
    expect(suggestedHours(coin, NOW)).toBe(168);
  });

  test("href → parsePrefill round-trips", () => {
    const parse = (href: string) => parsePrefill(Object.fromEntries(new URL(href, "https://x").searchParams));
    expect(parse(prefillHref(pool, NOW))).toEqual({ subject: { kind: "onchain_token", address: MINT, pool: POOL }, label: "BONK", hours: 24 });
    expect(parse(prefillHref(coin, NOW))).toEqual({ subject: { kind: "coin", id: "bonk" }, label: "BONK", hours: 168 });
  });

  test("bad input is ignored", () => {
    expect(parsePrefill({})).toBeNull();
    expect(parsePrefill({ cg: "coin:../x" })).toBeNull();
    expect(parsePrefill({ cg: `sol:${MINT}:${MINT}` })).toBeNull();
    expect(parsePrefill({ cg: `sol:${MINT}` })).toBeNull();
    expect(parsePrefill({ cg: "coin:bonk", h: "99999", label: "<script>" })).toEqual({ subject: { kind: "coin", id: "bonk" }, label: "script", hours: 168 });
  });
});
