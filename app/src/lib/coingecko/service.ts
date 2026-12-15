/**
 * CoinGecko endpoints → normalized shapes (./types). Server-only.
 * Field names follow docs.coingecko.com/reference (checked 2026-12-14).
 * Missing values stay null; nothing here substitutes a default number.
 */
import { CgError, TTL, cgGet } from "./client";
import type { CandleHistory, ChartTf, CoinDetail, CoinHit, History, OhlcCandle, PoolSummary, PriceAt, PricePoint, SearchResult, TokenDetail, TokenHit, TrendCard, Trending } from "./types";

export const NETWORK = "solana";
const COIN_ID = /^[a-z0-9][a-z0-9._-]{0,99}$/;
const SOL_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const isCoinId = (s: string) => COIN_ID.test(s);
export const isSolAddress = (s: string) => SOL_ADDRESS.test(s);

/** CoinGecko sends on-chain numbers as strings; anything non-finite becomes null. */
export function num(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}
const str = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v : null);
const isoSeconds = (v: unknown) => {
  const t = typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? Math.floor(t / 1000) : null;
};
/** GeckoTerminal ids look like "solana_<address>". */
const idAddress = (id: unknown) => (typeof id === "string" && id.startsWith(`${NETWORK}_`) ? id.slice(NETWORK.length + 1) : null);

// ── raw shapes (only the fields we read) ──
type Rel = { data?: { id?: string; type?: string } | null };
interface RawPool {
  id?: string;
  attributes?: {
    address?: string;
    name?: string;
    pool_created_at?: string | null;
    reserve_in_usd?: string | null;
    volume_usd?: { h24?: string | null };
    price_change_percentage?: { h24?: string | null };
    base_token_price_usd?: string | null;
    quote_token_price_usd?: string | null;
    token_price_usd?: string | null;
  };
  relationships?: { base_token?: Rel; quote_token?: Rel };
}
interface RawToken {
  id?: string;
  type?: string;
  attributes?: { address?: string; name?: string; symbol?: string; image_url?: string | null; coingecko_coin_id?: string | null };
}

function poolSummary(p: RawPool, priceUsd: number | null): PoolSummary | null {
  const a = p.attributes;
  const address = str(a?.address);
  if (!a || !address) return null;
  return {
    address,
    name: str(a.name) ?? address,
    priceUsd,
    reserveUsd: num(a.reserve_in_usd),
    volume24hUsd: num(a.volume_usd?.h24),
    createdAt: isoSeconds(a.pool_created_at),
  };
}

// ── search ──

async function searchCoins(query: string): Promise<CoinHit[]> {
  const r = await cgGet<{ coins?: Array<{ id?: string; name?: string; symbol?: string; thumb?: string; market_cap_rank?: number | null }> }>("/search", { query }, TTL.search);
  return (r.coins ?? [])
    .filter((c) => c.id && c.name && c.symbol)
    .slice(0, 8)
    .map((c) => ({ kind: "coin", id: c.id!, name: c.name!, symbol: c.symbol!.toUpperCase(), thumb: str(c.thumb), marketCapRank: num(c.market_cap_rank) }));
}

async function searchTokens(query: string): Promise<TokenHit[]> {
  const r = await cgGet<{ data?: RawPool[]; included?: RawToken[] }>("/onchain/search/pools", { query, network: NETWORK, include: "base_token" }, TTL.search);
  const tokens = new Map((r.included ?? []).filter((t) => t.type === "token" && t.id).map((t) => [t.id!, t]));
  const best = new Map<string, TokenHit>();
  for (const p of r.data ?? []) {
    const baseId = p.relationships?.base_token?.data?.id;
    const t = baseId ? tokens.get(baseId) : undefined;
    const address = str(t?.attributes?.address);
    const pool = poolSummary(p, num(p.attributes?.base_token_price_usd));
    if (!t?.attributes || !address || !pool) continue;
    const prev = best.get(address);
    if (prev && (prev.pool.reserveUsd ?? -1) >= (pool.reserveUsd ?? -1)) continue;
    best.set(address, {
      kind: "onchain_token",
      network: NETWORK,
      address,
      name: str(t.attributes.name) ?? address,
      symbol: (str(t.attributes.symbol) ?? "?").toUpperCase(),
      image: str(t.attributes.image_url),
      coinId: str(t.attributes.coingecko_coin_id),
      pool,
    });
  }
  return [...best.values()].sort((a, b) => (b.pool.reserveUsd ?? -1) - (a.pool.reserveUsd ?? -1)).slice(0, 10);
}

/** Listed coins and Solana on-chain tokens. One half failing still returns the other. */
export async function search(query: string): Promise<SearchResult> {
  const [coins, tokens] = await Promise.allSettled([searchCoins(query), searchTokens(query)]);
  if (coins.status === "rejected" && tokens.status === "rejected") throw coins.reason;
  const failed = coins.status === "rejected" ? { failed: "coins" as const, reason: coins.reason } : tokens.status === "rejected" ? { failed: "tokens" as const, reason: tokens.reason } : null;
  return {
    coins: coins.status === "fulfilled" ? coins.value : [],
    tokens: tokens.status === "fulfilled" ? tokens.value : [],
    partial: failed && { failed: failed.failed, message: failed.reason instanceof Error ? failed.reason.message : "failed" },
  };
}

// ── detail ──

export async function coinDetail(id: string): Promise<CoinDetail> {
  const r = await cgGet<{
    id?: string;
    name?: string;
    symbol?: string;
    image?: { small?: string };
    platforms?: Record<string, string>;
    detail_platforms?: Record<string, { contract_address?: string }>;
    categories_details?: Array<{ id?: string }>;
    market_data?: {
      current_price?: { usd?: number };
      market_cap?: { usd?: number };
      fully_diluted_valuation?: { usd?: number };
      total_volume?: { usd?: number };
      last_updated?: string;
    };
  }>(`/coins/${id}`, { localization: false, tickers: false, market_data: true, community_data: false, developer_data: false, sparkline: false, include_categories_details: true }, TTL.price);
  const md = r.market_data;
  return {
    kind: "coin",
    id: r.id ?? id,
    name: r.name ?? id,
    symbol: (r.symbol ?? id).toUpperCase(),
    image: str(r.image?.small),
    priceUsd: num(md?.current_price?.usd),
    marketCapUsd: num(md?.market_cap?.usd) || null, // CoinGecko reports 0 when it has no market cap
    fdvUsd: num(md?.fully_diluted_valuation?.usd) || null,
    volume24hUsd: num(md?.total_volume?.usd),
    solanaMint: str(r.detail_platforms?.[NETWORK]?.contract_address) ?? str(r.platforms?.[NETWORK]),
    categoryIds: (r.categories_details ?? []).map((c) => str(c.id)).filter((x): x is string => x !== null),
    updatedAt: isoSeconds(md?.last_updated),
  };
}

export async function tokenDetail(address: string): Promise<TokenDetail> {
  const r = await cgGet<{
    data?: {
      attributes?: {
        address?: string;
        name?: string;
        symbol?: string;
        image_url?: string | null;
        coingecko_coin_id?: string | null;
        price_usd?: string | null;
        fdv_usd?: string | null;
        market_cap_usd?: string | null;
        total_reserve_in_usd?: string | null;
        volume_usd?: { h24?: string | null };
      };
    };
  }>(`/onchain/networks/${NETWORK}/tokens/${address}`, {}, TTL.price);
  const a = r.data?.attributes;
  if (!a) throw new CgError("NOT_FOUND", "CoinGecko has no data for that token.", 404);
  return {
    kind: "onchain_token",
    network: NETWORK,
    address: a.address ?? address,
    name: str(a.name) ?? address,
    symbol: (str(a.symbol) ?? "?").toUpperCase(),
    image: str(a.image_url),
    coinId: str(a.coingecko_coin_id),
    priceUsd: num(a.price_usd),
    fdvUsd: num(a.fdv_usd),
    marketCapUsd: num(a.market_cap_usd),
    totalReserveUsd: num(a.total_reserve_in_usd),
    volume24hUsd: num(a.volume_usd?.h24),
  };
}

/** Top Solana pools for a token, deepest/most active first (CoinGecko's default sort). */
export async function tokenPools(address: string): Promise<PoolSummary[]> {
  const r = await cgGet<{ data?: RawPool[] }>(`/onchain/networks/${NETWORK}/tokens/${address}/pools`, {}, TTL.price);
  return (r.data ?? []).map((p) => poolSummary(p, num(p.attributes?.token_price_usd))).filter((p): p is PoolSummary => p !== null);
}

/** One pool, priced for `token` (which must be the pool's base or quote token). */
export async function pool(address: string, token: string): Promise<PoolSummary> {
  const r = await cgGet<{ data?: RawPool }>(`/onchain/networks/${NETWORK}/pools/${address}`, {}, TTL.price);
  const p = r.data;
  if (!p) throw new CgError("NOT_FOUND", "CoinGecko has no data for that pool.", 404);
  const base = idAddress(p.relationships?.base_token?.data?.id);
  const quote = idAddress(p.relationships?.quote_token?.data?.id);
  const price = base === token ? num(p.attributes?.base_token_price_usd) : quote === token ? num(p.attributes?.quote_token_price_usd) : null;
  if (base !== token && quote !== token) throw new CgError("BAD_REQUEST", "That token isn't traded in this pool.", 400);
  const s = poolSummary(p, price);
  if (!s) throw new CgError("NOT_FOUND", "CoinGecko has no data for that pool.", 404);
  return s;
}

// ── history ──

const byTime = (a: PricePoint, b: PricePoint) => a[0] - b[0];

export async function coinHistory(id: string, days: number): Promise<History> {
  const r = await cgGet<{ prices?: Array<[number, number]> }>(`/coins/${id}/market_chart`, { vs_currency: "usd", days }, TTL.history);
  const points = (r.prices ?? [])
    .map(([ms, p]): PricePoint => [Math.floor(ms / 1000), p])
    .filter(([t, p]) => Number.isFinite(t) && Number.isFinite(p) && p > 0)
    .sort(byTime);
  return { points, source: `coin:market_chart?days=${days}` };
}

export type OhlcvFrame = "day" | "hour" | "minute";

/** Pool candles priced in USD for `token`; returns close prices. `limit` ≤ 1000 per CoinGecko. */
export async function poolHistory(poolAddress: string, token: string, frame: OhlcvFrame, limit: number, beforeTimestamp?: number): Promise<{ candles: Array<[number, number, number]>; source: string }> {
  const r = await cgGet<{ data?: { attributes?: { ohlcv_list?: number[][] } } }>(
    `/onchain/networks/${NETWORK}/pools/${poolAddress}/ohlcv/${frame}`,
    { aggregate: 1, limit: Math.min(1000, Math.max(1, Math.floor(limit))), currency: "usd", token, before_timestamp: beforeTimestamp },
    beforeTimestamp ? TTL.settled : TTL.history,
  );
  // [timestamp, open, high, low, close, volume]; sort ourselves, the docs don't promise an order
  const candles = (r.data?.attributes?.ohlcv_list ?? [])
    .filter((c) => c.length >= 5 && c.slice(0, 5).every(Number.isFinite) && c[1]! > 0 && c[4]! > 0)
    .map((c): [number, number, number] => [c[0]!, c[1]!, c[4]!])
    .sort((a, b) => a[0] - b[0]);
  return { candles, source: `pool:ohlcv/${frame}` };
}

export async function poolCloseHistory(poolAddress: string, token: string, frame: OhlcvFrame, limit: number): Promise<History> {
  const { candles, source } = await poolHistory(poolAddress, token, frame, limit);
  return { points: candles.map(([t, , close]) => [t, close]), source };
}

// ── candles (charts) ──

/** Per timeframe: the finest CoinGecko granularity that covers the window (docs: /coins/{id}/ohlc auto is 4h for 3–30 days; interval=hourly|daily on paid plans). */
export const CANDLE_PLAN: Record<ChartTf, { step: number; coin: { days: number; interval?: "hourly" | "daily" }; pool: { frame: OhlcvFrame; aggregate: number; limit: number } }> = {
  "1h": { step: 3_600, coin: { days: 7, interval: "hourly" }, pool: { frame: "hour", aggregate: 1, limit: 168 } },
  "4h": { step: 14_400, coin: { days: 30 }, pool: { frame: "hour", aggregate: 4, limit: 180 } },
  "1d": { step: 86_400, coin: { days: 90, interval: "daily" }, pool: { frame: "day", aggregate: 1, limit: 90 } },
};

/**
 * Raw `[t, o, h, l, c, …]` rows → candles keyed by bucket open, oldest first, one per bucket.
 * Coin OHLC timestamps are the candle's close time (ms); pool OHLCV timestamps are its open (s).
 */
export function normalizeOhlc(rows: number[][], step: number, stamp: "close-ms" | "open-s"): OhlcCandle[] {
  const out = new Map<number, OhlcCandle>();
  for (const r of rows) {
    if (r.length < 5 || !r.slice(0, 5).every(Number.isFinite)) continue;
    const [t, open, high, low, close] = r as [number, number, number, number, number];
    if (!(open > 0 && high > 0 && low > 0 && close > 0)) continue;
    const time = stamp === "close-ms" ? Math.floor((Math.floor(t / 1000) - 1) / step) * step : Math.floor(t / step) * step;
    out.set(time, { time, open, high: Math.max(high, open, close), low: Math.min(low, open, close), close });
  }
  return [...out.values()].sort((a, b) => a.time - b.time);
}

export async function coinCandles(id: string, tf: ChartTf): Promise<CandleHistory> {
  const { step, coin } = CANDLE_PLAN[tf];
  const rows = await cgGet<number[][]>(`/coins/${id}/ohlc`, { vs_currency: "usd", days: coin.days, interval: coin.interval }, TTL.history);
  return { candles: normalizeOhlc(Array.isArray(rows) ? rows : [], step, "close-ms"), step, source: `coin:ohlc?days=${coin.days}${coin.interval ? `&interval=${coin.interval}` : ""}` };
}

export async function poolCandles(poolAddress: string, token: string, tf: ChartTf): Promise<CandleHistory> {
  const { step, pool } = CANDLE_PLAN[tf];
  const r = await cgGet<{ data?: { attributes?: { ohlcv_list?: number[][] } } }>(
    `/onchain/networks/${NETWORK}/pools/${poolAddress}/ohlcv/${pool.frame}`,
    { aggregate: pool.aggregate, limit: pool.limit, currency: "usd", token },
    TTL.history,
  );
  return { candles: normalizeOhlc(r.data?.attributes?.ohlcv_list ?? [], step, "open-s"), step, source: `pool:ohlcv/${pool.frame}?aggregate=${pool.aggregate}` };
}

// ── price at a time (resolution evidence) ──

/** First CoinGecko price at or after `ts` for a listed coin; null if none exists yet. */
export async function coinPriceAt(id: string, ts: number, now = Math.floor(Date.now() / 1000)): Promise<PriceAt | null> {
  // Within the last day market_chart/range is 5-minutely, otherwise hourly: widen the window to match.
  const span = now - ts < 86_400 ? 3_600 : 6 * 3_600;
  const to = Math.min(now, ts + span);
  if (to <= ts) return null;
  const r = await cgGet<{ prices?: Array<[number, number]> }>(`/coins/${id}/market_chart/range`, { vs_currency: "usd", from: ts, to }, now - ts > 86_400 ? TTL.settled : TTL.price);
  const first = (r.prices ?? [])
    .map(([ms, p]): PricePoint => [Math.floor(ms / 1000), p])
    .filter(([t, p]) => t >= ts && Number.isFinite(p) && p > 0)
    .sort(byTime)[0];
  return first ? { target: ts, at: first[0], priceUsd: first[1], source: "coin:market_chart/range" } : null;
}

/**
 * First traded price at or after `ts` in one specific pool: the open of the first
 * minute candle starting at or after `ts`. Quiet pools can go an hour without a
 * trade, so this looks up to 6h ahead at minute precision (1000 candles also reach
 * back past `ts` for busy pools), then up to 48h ahead in hourly candles.
 * Null if nothing traded yet.
 */
export async function poolPriceAt(poolAddress: string, token: string, ts: number, now = Math.floor(Date.now() / 1000)): Promise<PriceAt | null> {
  const attempts: Array<[OhlcvFrame, number, number]> = [
    ["minute", 6 * 3_600, 1000],
    ["hour", 48 * 3_600, 100],
  ];
  for (const [frame, span, limit] of attempts) {
    const before = Math.min(now, ts + span);
    if (before < ts) return null;
    const { candles, source } = await poolHistory(poolAddress, token, frame, limit, before);
    const first = candles.find(([t]) => t >= ts);
    if (first) return { target: ts, at: first[0], priceUsd: first[1], source: `${source} (open)` };
  }
  return null;
}

// ── trending launchpad ──

async function trendingCoins(): Promise<TrendCard[]> {
  const r = await cgGet<{
    coins?: Array<{ item?: { id?: string; name?: string; symbol?: string; small?: string; thumb?: string; data?: { price?: number; price_change_percentage_24h?: { usd?: number } } } }>;
  }>("/search/trending", {}, TTL.search);
  return (r.coins ?? [])
    .map((c) => c.item)
    .filter((c): c is NonNullable<typeof c> => !!c?.id && !!c.name && !!c.symbol)
    .slice(0, 10)
    .map((c) => ({
      kind: "coin" as const,
      id: c.id!,
      address: null,
      pool: null,
      poolName: null,
      name: c.name!,
      symbol: c.symbol!.toUpperCase(),
      image: str(c.small) ?? str(c.thumb),
      priceUsd: num(c.data?.price),
      change24hPct: num(c.data?.price_change_percentage_24h?.usd),
      liquidityUsd: null,
      createdAt: null,
    }));
}

/** Solana pools (trending or new) as cards for their base token. */
async function poolCards(path: string): Promise<TrendCard[]> {
  const r = await cgGet<{ data?: RawPool[]; included?: RawToken[] }>(path, { include: "base_token" }, TTL.search);
  const tokens = new Map((r.included ?? []).filter((t) => t.type === "token" && t.id).map((t) => [t.id!, t]));
  const seen = new Set<string>();
  const out: TrendCard[] = [];
  for (const p of r.data ?? []) {
    const t = tokens.get(p.relationships?.base_token?.data?.id ?? "");
    const address = str(t?.attributes?.address);
    const pool = str(p.attributes?.address);
    if (!t?.attributes || !address || !pool || seen.has(address)) continue;
    seen.add(address);
    out.push({
      kind: "onchain_token",
      id: str(t.attributes.coingecko_coin_id),
      address,
      pool,
      poolName: str(p.attributes?.name),
      name: str(t.attributes.name) ?? address,
      symbol: (str(t.attributes.symbol) ?? "?").toUpperCase(),
      image: str(t.attributes.image_url),
      priceUsd: num(p.attributes?.base_token_price_usd),
      change24hPct: num(p.attributes?.price_change_percentage?.h24),
      liquidityUsd: num(p.attributes?.reserve_in_usd),
      createdAt: isoSeconds(p.attributes?.pool_created_at),
    });
  }
  return out.slice(0, 10);
}

/** Trending coins, trending Solana pools and new Solana pools. Each section fails independently. */
export async function trending(): Promise<Trending> {
  const [coins, hot, fresh] = await Promise.allSettled([trendingCoins(), poolCards(`/onchain/networks/${NETWORK}/trending_pools`), poolCards(`/onchain/networks/${NETWORK}/new_pools`)]);
  if (coins.status === "rejected" && hot.status === "rejected" && fresh.status === "rejected") throw coins.reason;
  const failed: Trending["failed"] = [];
  if (coins.status === "rejected") failed.push("coins");
  if (hot.status === "rejected") failed.push("trendingPools");
  if (fresh.status === "rejected") failed.push("newPools");
  return {
    coins: coins.status === "fulfilled" ? coins.value : [],
    trendingPools: hot.status === "fulfilled" ? hot.value : [],
    newPools: fresh.status === "fulfilled" ? fresh.value : [],
    failed,
  };
}
