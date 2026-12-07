/**
 * Position and cross-margin math. Mirrors programs/percsmarket/src/math/margin.rs.
 * See BACKEND.md §7.2–7.3. Equity is signed.
 */
import { BPS, MathError, PRICE_SCALE, divCeil } from "./fixed";

/** Borrow index precision: 1e12 = 100% of notional. */
export const BORROW_SCALE = 1_000_000_000_000n;

export const sharesFor = (notional: bigint, entry: bigint) => (notional * PRICE_SCALE) / entry;

/** shares · side_price(mark), rounded up. */
export const notional = (shares: bigint, sideMark: bigint) => divCeil(shares * sideMark, PRICE_SCALE);

/** shares · (side_mark − entry); gains floor, losses ceil. */
export function pnl(shares: bigint, sideMark: bigint, entry: bigint): bigint {
  return sideMark >= entry ? (shares * (sideMark - entry)) / PRICE_SCALE : -divCeil(shares * (entry - sideMark), PRICE_SCALE);
}

export function borrowFee(notional: bigint, indexNow: bigint, snapshot: bigint): bigint {
  if (indexNow < snapshot) throw new MathError("index went backwards");
  return divCeil(notional * (indexNow - snapshot), BORROW_SCALE);
}

/** Index growth over dt seconds: hourly rate plus a skew surcharge up to 2×. */
export function borrowIndexDelta(rateBpsPerHour: bigint, dt: bigint, oiYes: bigint, oiNo: bigint): bigint {
  if (dt <= 0n) return 0n;
  const base = divCeil(rateBpsPerHour * dt * BORROW_SCALE, BPS * 3_600n);
  const total = oiYes + oiNo;
  if (total === 0n) return base;
  const skew = oiYes > oiNo ? oiYes - oiNo : oiNo - oiYes;
  return base + divCeil(base * skew, total);
}

export interface PositionHealth {
  notional: bigint;
  pnl: bigint;
  borrowFee: bigint;
  imFrac: bigint;
  mmFrac: bigint;
}

export interface AccountHealth {
  collateral: bigint;
  equity: bigint;
  imReq: bigint;
  mmReq: bigint;
}

export const positionIm = (p: PositionHealth) => divCeil(p.notional * p.imFrac, PRICE_SCALE);
export const positionMm = (p: PositionHealth) => divCeil(p.notional * p.mmFrac, PRICE_SCALE);

/** collateral = usdc + Σ haircut pledge values; equity = collateral + Σ pnl − Σ fees − debt. */
export function accountHealth(usdc: bigint, pledgeValues: bigint[], positions: PositionHealth[], debt = 0n): AccountHealth {
  const collateral = pledgeValues.reduce((a, v) => a + v, usdc);
  let equity = collateral - debt;
  let imReq = 0n;
  let mmReq = 0n;
  for (const p of positions) {
    equity += p.pnl - p.borrowFee;
    imReq += positionIm(p);
    mmReq += positionMm(p);
  }
  return { collateral, equity, imReq, mmReq };
}

export type HealthState = "healthy" | "over-levered" | "liquidatable";

export function healthState(h: AccountHealth): HealthState {
  if (h.equity < h.mmReq) return "liquidatable";
  if (h.equity < h.imReq) return "over-levered";
  return "healthy";
}
