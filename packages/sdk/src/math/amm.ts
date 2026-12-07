/**
 * Complete-set fixed-product AMM. Mirrors programs/percsmarket/src/math/amm.rs.
 * Results round in the pool's favor so r_yes·r_no never decreases. See BACKEND.md §5.
 */
import { BPS, MathError, PRICE_SCALE, divCeil, type Side } from "./fixed";

export interface Pool {
  rYes: bigint;
  rNo: bigint;
}

export interface Fill {
  /** Tokens (buy) or USDC (sell) paid to the trader. */
  out: bigint;
  /** USDC fee kept for LPs. */
  fee: bigint;
  pool: Pool;
}

const sides = (p: Pool, side: Side): [bigint, bigint] => (side === "yes" ? [p.rYes, p.rNo] : [p.rNo, p.rYes]);
const fromSides = (side: Side, mine: bigint, other: bigint): Pool => (side === "yes" ? { rYes: mine, rNo: other } : { rYes: other, rNo: mine });

/** Integer square root, rounded down. */
export function isqrt(n: bigint): bigint {
  if (n < 0n) throw new MathError("sqrt of negative");
  if (n < 2n) return n;
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2));
  for (;;) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}

export function isqrtCeil(n: bigint): bigint {
  const r = isqrt(n);
  return r * r === n ? r : r + 1n;
}

/** p_yes = r_no / (r_yes + r_no), rounded down. */
export function priceYes(p: Pool): bigint {
  const total = p.rYes + p.rNo;
  if (total === 0n) throw new MathError("empty pool");
  return (p.rNo * PRICE_SCALE) / total;
}

/** Fee on `amount`, rounded up. */
export const feeOf = (amount: bigint, feeBps: bigint) => divCeil(amount * feeBps, BPS);

export function buy(pool: Pool, side: Side, usdcIn: bigint, feeBps: bigint): Fill {
  const fee = feeOf(usdcIn, feeBps);
  const x = usdcIn - fee;
  if (x <= 0n) throw new MathError("amount too small");
  const [mine, other] = sides(pool, side);
  const k = pool.rYes * pool.rNo;
  const otherAfter = other + x;
  const mineAfter = divCeil(k, otherAfter);
  return { out: mine + x - mineAfter, fee, pool: fromSides(side, mineAfter, otherAfter) };
}

export function sell(pool: Pool, side: Side, shares: bigint, feeBps: bigint): Fill {
  if (shares <= 0n) throw new MathError("amount too small");
  const [mine, other] = sides(pool, side);
  const k = pool.rYes * pool.rNo;
  const a = mine + shares;
  const b = other;
  const sum = a + b;
  const disc = sum * sum - 4n * (a * b - k);
  const root = isqrtCeil(disc);
  let x = (sum - (root < sum ? root : sum)) / 2n;
  if (x > b) x = b;
  const fee = feeOf(x, feeBps);
  return { out: x - fee, fee, pool: fromSides(side, a - x, b - x) };
}

/** [pool after, lp shares minted, YES back, NO back]. */
export function addLiquidity(pool: Pool, totalShares: bigint, usdc: bigint): [Pool, bigint, bigint, bigint] {
  const heavy = pool.rYes > pool.rNo ? pool.rYes : pool.rNo;
  if (heavy === 0n || totalShares === 0n) return [{ rYes: usdc, rNo: usdc }, usdc, 0n, 0n];
  const addYes = (usdc * pool.rYes) / heavy;
  const addNo = (usdc * pool.rNo) / heavy;
  const minted = (usdc * totalShares) / heavy;
  return [{ rYes: pool.rYes + addYes, rNo: pool.rNo + addNo }, minted, usdc - addYes, usdc - addNo];
}

/** [pool after, YES out, NO out]. */
export function removeLiquidity(pool: Pool, totalShares: bigint, shares: bigint): [Pool, bigint, bigint] {
  if (shares > totalShares || totalShares === 0n) throw new MathError("not enough shares");
  const y = (pool.rYes * shares) / totalShares;
  const n = (pool.rNo * shares) / totalShares;
  return [{ rYes: pool.rYes - y, rNo: pool.rNo - n }, y, n];
}
