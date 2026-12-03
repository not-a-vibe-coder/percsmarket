/**
 * Fixed-point primitives. Mirrors programs/percsmarket/src/math/fixed.rs.
 * All protocol values are bigint; no floats. See BACKEND.md §2.
 */

/** Prices / probabilities / fractions are in [0, PRICE_SCALE]. */
export const PRICE_SCALE = 1_000_000n;
export const USDC_DECIMALS = 6;
export const USDC_UNIT = 1_000_000n;
/** 10_000 bps = 100%. */
export const BPS = 10_000n;

export type Side = "yes" | "no";

export class MathError extends Error {
  constructor(message = "MathOverflow") {
    super(message);
    this.name = "MathError";
  }
}

/** Floor division (toward −∞), correct for negative numerators. */
export function divFloor(a: bigint, b: bigint): bigint {
  if (b === 0n) throw new MathError("division by zero");
  const q = a / b;
  return a % b !== 0n && a < 0n !== b < 0n ? q - 1n : q;
}

/** Ceil division (toward +∞). */
export function divCeil(a: bigint, b: bigint): bigint {
  if (b === 0n) throw new MathError("division by zero");
  const q = a / b;
  return a % b !== 0n && a < 0n === b < 0n ? q + 1n : q;
}

export const min = (a: bigint, b: bigint) => (a < b ? a : b);
export const max = (a: bigint, b: bigint) => (a > b ? a : b);

/** Convert bps (10_000 = 100%) to PRICE_SCALE units (1_000_000 = 100%). */
export const bpsToScale = (bps: bigint) => bps * (PRICE_SCALE / BPS);

/** side_price(side, p): p for YES, PRICE_SCALE − p for NO. */
export function sidePrice(side: Side, pYes: bigint): bigint {
  if (pYes < 0n || pYes > PRICE_SCALE) throw new MathError("price out of range");
  return side === "yes" ? pYes : PRICE_SCALE - pYes;
}

/** Display only: a fixed-point value as a JS number. Never feed back into math. */
export const toNumber = (x: bigint, scale: bigint = PRICE_SCALE) => Number(x) / Number(scale);
