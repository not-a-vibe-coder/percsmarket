/**
 * Cross-collateral haircuts. Mirrors programs/percsmarket/src/math/haircut.rs.
 * Haircuts are PRICE_SCALE units in [0, PRICE_SCALE], rounded up. See BACKEND.md §8.
 */
import { MathError, PRICE_SCALE, bpsToScale, divCeil, min } from "./fixed";
import { decayProgress, type DecayParams } from "./decay";
import type { RiskParams } from "./params";

export type HaircutParams = Pick<RiskParams, "hBaseBps" | "hVolBps" | "hTimeBps" | "hParlayBaseBps">;

/** 4·p·(1 − p). */
export function volTerm(p: bigint): bigint {
  if (p < 0n || p > PRICE_SCALE) throw new MathError("price out of range");
  return divCeil(4n * p * (PRICE_SCALE - p), PRICE_SCALE);
}

export function hToken(pSide: bigint, tau: bigint, h: HaircutParams, d: Pick<DecayParams, "tauCut" | "tauRamp">): bigint {
  if (tau < d.tauCut) return PRICE_SCALE;
  const vol = divCeil(h.hVolBps * 100n * volTerm(pSide), PRICE_SCALE);
  const time = divCeil(h.hTimeBps * 100n * decayProgress(tau, d), PRICE_SCALE);
  return min(h.hBaseBps * 100n + vol + time, PRICE_SCALE);
}

export const hParlay = (maxLegHaircut: bigint, h: HaircutParams) => min(bpsToScale(h.hParlayBaseBps) + maxLegHaircut, PRICE_SCALE);

/** value · (1 − h), rounded down. */
export const applyHaircut = (value: bigint, haircut: bigint) => (value * (PRICE_SCALE - min(haircut, PRICE_SCALE))) / PRICE_SCALE;
