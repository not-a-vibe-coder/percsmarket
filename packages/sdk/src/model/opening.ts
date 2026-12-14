/**
 * Opening odds: the trade that moves a fixed-product pool from its current YES
 * price to a target. Off-chain helper (the program just sees a normal `buy`);
 * it uses the exact SDK AMM math (`math/amm.ts`) to check its own answer.
 *
 * Buying side s with x' USDC (after fee) mints x' sets into the pool:
 *   other' = other + x',  mine' = k / other'
 *   side price = other' / (mine' + other') = other'² / (k + other'²)
 * so reaching side price q needs other' = √(k·q / (1 − q)).
 */
import { buy, isqrt, priceYes, type Fill, type Pool } from "../math/amm";
import { BPS, PRICE_SCALE, type Side } from "../math/fixed";

/** Opening odds are kept inside [5%, 95%] so a market never opens pinned to an extreme. */
export const OPENING_MIN = 50_000n;
export const OPENING_MAX = 950_000n;

export const clampOpening = (p: bigint) => (p < OPENING_MIN ? OPENING_MIN : p > OPENING_MAX ? OPENING_MAX : p);

/** Model probability (float in [0,1]) → PRICE_SCALE price clamped to [5%, 95%]. */
export function openingPrice(prob: number): bigint {
  if (!Number.isFinite(prob)) throw new Error("probability must be finite");
  return clampOpening(BigInt(Math.round(Math.min(1, Math.max(0, prob)) * Number(PRICE_SCALE))));
}

export interface OpeningTrade {
  side: Side;
  /** USDC (base units) to pass to `buy`, fee included. */
  usdcIn: bigint;
  /** The exact fill under SDK AMM math, including the resulting pool. */
  fill: Fill;
  /** YES price after the trade (PRICE_SCALE). */
  priceAfter: bigint;
}

/**
 * Smallest `buy` that moves the pool's YES price to `targetYes` (PRICE_SCALE),
 * or null when the pool is already within `tolerance` of it.
 * The resulting price is within a few PRICE_SCALE units of the target.
 */
export function tradeToPrice(pool: Pool, targetYes: bigint, feeBps: bigint, tolerance = 1n): OpeningTrade | null {
  if (targetYes <= 0n || targetYes >= PRICE_SCALE) throw new Error("target must be strictly between 0 and 1");
  const p0 = priceYes(pool);
  const diff = targetYes - p0;
  if ((diff < 0n ? -diff : diff) <= tolerance) return null;

  const side: Side = targetYes > p0 ? "yes" : "no";
  const q = side === "yes" ? targetYes : PRICE_SCALE - targetYes; // target price of the side bought
  const other = side === "yes" ? pool.rNo : pool.rYes;
  const k = pool.rYes * pool.rNo;
  const otherAfter = isqrt((k * q) / (PRICE_SCALE - q));
  const net = otherAfter - other;
  if (net <= 0n) return null;
  // closed-form estimate grossed up for the fee, then binary-search the smallest buy that reaches q
  // (prices round to PRICE_SCALE, so the exact integer answer comes from the SDK `buy` itself)
  const reaches = (x: bigint) => {
    try {
      return sidePrice(buy(pool, side, x, feeBps).pool, side) >= q;
    } catch {
      return false; // amount too small to trade
    }
  };
  let hi = (net * BPS) / (BPS - feeBps) + 2n;
  while (!reaches(hi)) hi *= 2n;
  let lo = 0n; // never reaches (zero is not a trade)
  while (hi - lo > 1n) {
    const mid = (lo + hi) / 2n;
    if (reaches(mid)) hi = mid;
    else lo = mid;
  }
  const usdcIn = hi;
  const fill = buy(pool, side, usdcIn, feeBps);
  return { side, usdcIn, fill, priceAfter: priceYes(fill.pool) };
}

const sidePrice = (p: Pool, side: Side) => (side === "yes" ? priceYes(p) : PRICE_SCALE - priceYes(p));
