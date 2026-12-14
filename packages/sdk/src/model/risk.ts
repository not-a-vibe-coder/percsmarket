/**
 * Risk tiers for markets modelled on CoinGecko data. They only cap leverage in
 * the UI: the on-chain cap (decay schedule, BACKEND.md §7.1) is unchanged.
 * Missing data counts as risk, never as "fine".
 */

/** Pool liquidity (USD) below which leverage is capped at ELEVATED_LEVERAGE_CAP. */
export const LIQUIDITY_THIN_USD = 250_000;
/** Pool liquidity (USD) below which leverage is capped at 1x. */
export const LIQUIDITY_CRITICAL_USD = 50_000;
/** 24h volume (USD) below which leverage is capped at ELEVATED_LEVERAGE_CAP. */
export const VOLUME_THIN_USD = 100_000;
/** Annualized volatility above which leverage is capped at ELEVATED_LEVERAGE_CAP. */
export const VOL_HIGH = 1.5;
/** Annualized volatility above which leverage is capped at 1x. */
export const VOL_EXTREME = 3;
/** Pools younger than this (days) are capped at ELEVATED_LEVERAGE_CAP. */
export const POOL_YOUNG_DAYS = 7;
export const ELEVATED_LEVERAGE_CAP = 3;
export const HIGH_LEVERAGE_CAP = 1;

export interface RiskInputs {
  /** "onchain_token" markets are priced from one pool, so that pool's liquidity matters. */
  kind: "coin" | "onchain_token";
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  /** Annualized realized volatility. */
  sigma: number | null;
  /** Unix seconds the pool was created; null if unknown or not applicable. */
  poolCreatedAt: number | null;
}

export interface RiskAssessment {
  tier: "normal" | "elevated" | "high";
  /** UI leverage cap, or null for no extra cap. */
  leverageCap: number | null;
  /** Plain-language reasons, most severe first. */
  reasons: string[];
}

const usdShort = (x: number) => (x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : x >= 1e3 ? `$${Math.round(x / 1e3)}k` : `$${Math.round(x)}`);

export function assessRisk(r: RiskInputs, now: number): RiskAssessment {
  const high: string[] = [];
  const elevated: string[] = [];

  if (r.sigma === null || !Number.isFinite(r.sigma)) elevated.push("Volatility unknown: not enough CoinGecko price history");
  else if (r.sigma > VOL_EXTREME) high.push(`Extreme volatility (${Math.round(r.sigma * 100)}% annualized)`);
  else if (r.sigma > VOL_HIGH) elevated.push(`High volatility (${Math.round(r.sigma * 100)}% annualized)`);

  if (r.volume24hUsd === null || !Number.isFinite(r.volume24hUsd)) elevated.push("24h volume not reported by CoinGecko");
  else if (r.volume24hUsd < VOLUME_THIN_USD) elevated.push(`Thin 24h volume (${usdShort(r.volume24hUsd)})`);

  if (r.kind === "onchain_token") {
    if (r.liquidityUsd === null || !Number.isFinite(r.liquidityUsd)) elevated.push("Pool liquidity not reported by CoinGecko");
    else if (r.liquidityUsd < LIQUIDITY_CRITICAL_USD) high.push(`Very thin pool liquidity (${usdShort(r.liquidityUsd)})`);
    else if (r.liquidityUsd < LIQUIDITY_THIN_USD) elevated.push(`Thin pool liquidity (${usdShort(r.liquidityUsd)})`);
    if (r.poolCreatedAt !== null && now - r.poolCreatedAt < POOL_YOUNG_DAYS * 86_400) elevated.push(`Pool is under ${POOL_YOUNG_DAYS} days old`);
  }

  if (high.length) return { tier: "high", leverageCap: HIGH_LEVERAGE_CAP, reasons: [...high, ...elevated] };
  if (elevated.length) return { tier: "elevated", leverageCap: ELEVATED_LEVERAGE_CAP, reasons: elevated };
  return { tier: "normal", leverageCap: null, reasons: [] };
}
