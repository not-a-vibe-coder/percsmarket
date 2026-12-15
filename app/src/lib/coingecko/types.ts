/** Normalized CoinGecko data the /api/cg routes return. Safe to import in the browser. */

/** A number CoinGecko reported, or null when it didn't. Never a made-up fallback. */
export type Maybe = number | null;

export interface CoinHit {
  kind: "coin";
  id: string;
  name: string;
  symbol: string;
  thumb: string | null;
  marketCapRank: Maybe;
}

export interface PoolSummary {
  address: string;
  name: string;
  /** USD price of the token this pool was looked up for (null when not reported). */
  priceUsd: Maybe;
  reserveUsd: Maybe;
  volume24hUsd: Maybe;
  /** Unix seconds; null when CoinGecko doesn't report it. */
  createdAt: number | null;
}

export interface TokenHit {
  kind: "onchain_token";
  network: "solana";
  address: string;
  name: string;
  symbol: string;
  image: string | null;
  coinId: string | null;
  /** The deepest pool for this token in the search results. */
  pool: PoolSummary;
}

export interface SearchResult {
  coins: CoinHit[];
  tokens: TokenHit[];
  /** Which half failed, if one did; the other half is still real data. */
  partial: null | { failed: "coins" | "tokens"; message: string };
}

export interface CoinDetail {
  kind: "coin";
  id: string;
  name: string;
  symbol: string;
  image: string | null;
  priceUsd: Maybe;
  marketCapUsd: Maybe;
  fdvUsd: Maybe;
  volume24hUsd: Maybe;
  solanaMint: string | null;
  /** CoinGecko category ids (`categories_details[].id`), e.g. "meme-token". */
  categoryIds: string[];
  /** Unix seconds of CoinGecko's last update. */
  updatedAt: number | null;
}

export interface TokenDetail {
  kind: "onchain_token";
  network: "solana";
  address: string;
  name: string;
  symbol: string;
  image: string | null;
  coinId: string | null;
  priceUsd: Maybe;
  fdvUsd: Maybe;
  marketCapUsd: Maybe;
  totalReserveUsd: Maybe;
  volume24hUsd: Maybe;
}

/** `[unix seconds, USD price]`, oldest first. */
export type PricePoint = [number, number];

export interface History {
  points: PricePoint[];
  /** "coin:market_chart" or "pool:ohlcv/hour" etc.: where the points came from. */
  source: string;
}

/** Chart timeframes offered for CoinGecko candles. */
export type ChartTf = "1h" | "4h" | "1d";

/** One USD candle; `time` is the bucket's open, unix seconds. */
export interface OhlcCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface CandleHistory {
  candles: OhlcCandle[];
  /** Bucket length in seconds. */
  step: number;
  /** e.g. "coin:ohlc?days=7&interval=hourly" or "pool:ohlcv/hour?aggregate=4". */
  source: string;
}

export interface PriceAt {
  /** The requested time (market expiry). */
  target: number;
  /** Time of the data point used: the first one at or after `target`. */
  at: number;
  priceUsd: number;
  source: string;
}

/** One card on the trending launchpad strip. */
export interface TrendCard {
  kind: "coin" | "onchain_token";
  /** CoinGecko coin id (coins) or null. */
  id: string | null;
  /** Solana mint and the pool it trades in (on-chain tokens), else null. */
  address: string | null;
  pool: string | null;
  poolName: string | null;
  name: string;
  symbol: string;
  image: string | null;
  priceUsd: Maybe;
  change24hPct: Maybe;
  /** Pool liquidity; null for listed coins (trending coins don't report it). */
  liquidityUsd: Maybe;
  createdAt: number | null;
}

export interface Trending {
  coins: TrendCard[];
  trendingPools: TrendCard[];
  newPools: TrendCard[];
  /** Sections that failed; the rest is still real data. */
  failed: Array<"coins" | "trendingPools" | "newPools">;
}
