import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { CgError, clearCgCache, cgGet } from "../src/lib/coingecko/client";
import { respond } from "../src/lib/coingecko/http";
import { coinDetail, coinPriceAt, pool, poolPriceAt, search } from "../src/lib/coingecko/service";

const KEY = "test-key-not-real";
const realFetch = globalThis.fetch;
type Call = { url: string; headers: Record<string, string> };
let calls: Call[];

/** Route each URL to a canned [status, body] by the first matching substring. */
function mockFetch(routes: Array<[string, number, unknown]>) {
  globalThis.fetch = mock(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
    const hit = routes.find(([frag]) => url.includes(frag));
    if (!hit) return new Response("{}", { status: 404 });
    return new Response(JSON.stringify(hit[2]), { status: hit[1], headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
}

beforeEach(() => {
  calls = [];
  clearCgCache();
  process.env.COINGECKO_API_KEY = KEY;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("client", () => {
  test("sends the key only as the pro header, never in the URL", async () => {
    mockFetch([["/ping", 200, { ok: true }]]);
    await cgGet("/ping", { a: 1 }, 60);
    expect(calls[0]!.url).toBe("https://pro-api.coingecko.com/api/v3/ping?a=1");
    expect(calls[0]!.headers["x-cg-pro-api-key"]).toBe(KEY);
    expect(calls[0]!.url).not.toContain(KEY);
  });

  test("missing key is a clear NO_KEY error without calling upstream", async () => {
    delete process.env.COINGECKO_API_KEY;
    mockFetch([["/ping", 200, {}]]);
    await expect(cgGet("/ping", {}, 60)).rejects.toMatchObject({ code: "NO_KEY", status: 503 });
    expect(calls.length).toBe(0);
  });

  test("dedupes concurrent requests and caches within the TTL", async () => {
    mockFetch([["/ping", 200, { v: 1 }]]);
    const [a, b] = await Promise.all([cgGet("/ping", {}, 60), cgGet("/ping", {}, 60)]);
    expect(a).toEqual({ v: 1 });
    expect(b).toEqual({ v: 1 });
    await cgGet("/ping", {}, 60);
    expect(calls.length).toBe(1);
  });

  test("maps 401 and 429, and does not cache errors", async () => {
    mockFetch([["/rl", 429, {}], ["/auth", 401, {}]]);
    await expect(cgGet("/rl", {}, 60)).rejects.toMatchObject({ code: "RATE_LIMITED", status: 429 });
    await expect(cgGet("/rl", {}, 60)).rejects.toMatchObject({ code: "RATE_LIMITED" });
    expect(calls.length).toBe(2);
    const err = await cgGet("/auth", {}, 60).catch((e) => e);
    expect(err).toBeInstanceOf(CgError);
    expect(err.code).toBe("UNAUTHORIZED");
    expect(err.message).not.toContain(KEY);
  });

  test("respond() wraps data and maps CgError to its status", async () => {
    const ok = await respond(async () => 7, 60);
    expect(await ok.json()).toEqual({ data: 7 });
    const no = await respond(() => Promise.reject(new CgError("RATE_LIMITED", "slow down", 429)), 60);
    expect(no.status).toBe(429);
    expect(await no.json()).toEqual({ error: { code: "RATE_LIMITED", message: "slow down" } });
  });
});

describe("service", () => {
  test("search merges coins and Solana tokens, keeping each token's deepest pool", async () => {
    mockFetch([
      ["/search?query=bonk", 200, { coins: [{ id: "bonk", name: "Bonk", symbol: "bonk", thumb: "t.png", market_cap_rank: 60 }] }],
      [
        "/onchain/search/pools",
        200,
        {
          data: [
            { id: "solana_P1", attributes: { address: "P1", name: "BONK / SOL", reserve_in_usd: "1000", volume_usd: { h24: "50" }, base_token_price_usd: "0.00002", pool_created_at: "2024-01-01T00:00:00Z" }, relationships: { base_token: { data: { id: "solana_M", type: "token" } } } },
            { id: "solana_P2", attributes: { address: "P2", name: "BONK / USDC", reserve_in_usd: "9000", volume_usd: { h24: "70" }, base_token_price_usd: "0.000021" }, relationships: { base_token: { data: { id: "solana_M", type: "token" } } } },
          ],
          included: [{ id: "solana_M", type: "token", attributes: { address: "M", name: "Bonk", symbol: "Bonk", image_url: null, coingecko_coin_id: "bonk" } }],
        },
      ],
    ]);
    const r = await search("bonk");
    expect(r.coins).toEqual([{ kind: "coin", id: "bonk", name: "Bonk", symbol: "BONK", thumb: "t.png", marketCapRank: 60 }]);
    expect(r.tokens.length).toBe(1);
    expect(r.tokens[0]!.pool).toMatchObject({ address: "P2", reserveUsd: 9000, volume24hUsd: 70, priceUsd: 0.000021, createdAt: null });
    expect(calls.find((c) => c.url.includes("onchain"))!.url).toContain("network=solana");
    expect(r.partial).toBeNull();
  });

  test("search still returns coins when the on-chain half fails", async () => {
    mockFetch([["/search?query=x", 200, { coins: [] }], ["/onchain/search/pools", 429, {}]]);
    const r = await search("x");
    expect(r.partial?.failed).toBe("tokens");
  });

  test("coin detail reads market_data.*.usd and the Solana contract; 0 market cap becomes null", async () => {
    mockFetch([
      [
        "/coins/bonk",
        200,
        { id: "bonk", name: "Bonk", symbol: "bonk", detail_platforms: { solana: { contract_address: "DezX" } }, market_data: { current_price: { usd: 0.00002 }, market_cap: { usd: 0 }, fully_diluted_valuation: { usd: 1.8e9 }, total_volume: { usd: 3e7 }, last_updated: "2026-12-14T10:00:00Z" } },
      ],
    ]);
    const d = await coinDetail("bonk");
    expect(d).toMatchObject({ priceUsd: 0.00002, marketCapUsd: null, fdvUsd: 1.8e9, volume24hUsd: 3e7, solanaMint: "DezX", updatedAt: 1797242400 });
  });

  test("pool price is read for the requested token, base or quote", async () => {
    const body = { data: { attributes: { address: "P", name: "A / B", base_token_price_usd: "2", quote_token_price_usd: "1", reserve_in_usd: "5" }, relationships: { base_token: { data: { id: "solana_A" } }, quote_token: { data: { id: "solana_B" } } } } };
    mockFetch([["/pools/P", 200, body]]);
    expect((await pool("P", "A")).priceUsd).toBe(2);
    expect((await pool("P", "B")).priceUsd).toBe(1);
    await expect(pool("P", "C")).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  test("coin price at expiry is the first point at or after it", async () => {
    const ts = 1_800_000_000;
    mockFetch([["/market_chart/range", 200, { prices: [[(ts + 600) * 1000, 3], [(ts - 60) * 1000, 1], [(ts + 120) * 1000, 2]] }]]);
    const r = await coinPriceAt("solana", ts, ts + 10_000);
    expect(r).toEqual({ target: ts, at: ts + 120, priceUsd: 2, source: "coin:market_chart/range" });
    expect(calls[0]!.url).toContain(`from=${ts}`);
  });

  test("coin price at expiry is null before expiry, and when CoinGecko has no point yet", async () => {
    mockFetch([["/market_chart/range", 200, { prices: [] }]]);
    expect(await coinPriceAt("solana", 2_000, 1_000)).toBeNull();
    expect(await coinPriceAt("solana", 2_000, 2_500)).toBeNull();
  });

  test("pool price at expiry uses the open of the first candle at or after it, from that exact pool", async () => {
    const ts = 1_800_000_030;
    // newest first, like the docs example
    mockFetch([["/pools/POOL/ohlcv/minute", 200, { data: { attributes: { ohlcv_list: [[ts + 90, 5, 6, 4, 5.5, 10], [ts + 30, 4, 5, 3, 4.5, 10], [ts - 30, 3, 4, 2, 3.5, 10]] } } }]]);
    const r = await poolPriceAt("POOL", "MINT", ts, ts + 30_000);
    expect(r).toEqual({ target: ts, at: ts + 30, priceUsd: 4, source: "pool:ohlcv/minute (open)" });
    expect(calls[0]!.url).toContain("token=MINT");
    expect(calls[0]!.url).toContain(`before_timestamp=${ts + 6 * 3600}`);
    expect(calls[0]!.url).toContain("limit=1000");
  });

  test("quiet pool: falls back to hourly candles only when no minute candle follows", async () => {
    const ts = 1_800_000_000;
    mockFetch([
      ["/ohlcv/minute", 200, { data: { attributes: { ohlcv_list: [[ts - 600, 1, 1, 1, 1, 1]] } } }],
      ["/ohlcv/hour", 200, { data: { attributes: { ohlcv_list: [[ts - 1800, 1, 1, 1, 1, 1], [ts + 25_200, 2, 2, 2, 2, 1]] } } }],
    ]);
    expect(await poolPriceAt("POOL", "MINT", ts, ts + 200_000)).toEqual({ target: ts, at: ts + 25_200, priceUsd: 2, source: "pool:ohlcv/hour (open)" });
  });
});

import { CANDLE_PLAN, normalizeOhlc } from "../src/lib/coingecko/service";

describe("normalizeOhlc", () => {
  test("coin OHLC close-time ms stamps become bucket opens", () => {
    const h = 3_600;
    const rows = [
      [7_200_000, 1, 2, 0.5, 1.5], // closes 02:00 → opens 01:00
      [3_600_000, 1, 1.2, 0.9, 1], // closes 01:00 → opens 00:00
      [7_500_000, 1.5, 1.8, 1.4, 1.7], // in-progress candle closing 02:05 → opens 02:00
    ];
    expect(normalizeOhlc(rows, h, "close-ms").map((c) => c.time)).toEqual([0, 3_600, 7_200]);
  });
  test("pool open-time seconds, dedupes buckets and drops bad rows", () => {
    const rows = [
      [14_400, 1, 1, 1, 1],
      [14_400, 2, 3, 1, 2],
      [0, 0, 1, 1, 1],
      [28_800, 1, 1, 1],
      [28_800, 1, 0.5, 2, 1.5],
    ];
    const c = normalizeOhlc(rows, 14_400, "open-s");
    expect(c).toEqual([
      { time: 14_400, open: 2, high: 3, low: 1, close: 2 },
      { time: 28_800, open: 1, high: 1.5, low: 1, close: 1.5 },
    ]);
  });
  test("each timeframe covers at least a week", () => {
    for (const p of Object.values(CANDLE_PLAN)) {
      expect(p.coin.days).toBeGreaterThanOrEqual(7);
      expect(p.pool.limit * p.step).toBeGreaterThanOrEqual(7 * 86_400);
    }
  });
});
