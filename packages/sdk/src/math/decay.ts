/**
 * Leverage-cap decay schedule. Mirrors programs/thesis/src/math/decay.rs.
 * See BACKEND.md §7.1. Fractions are in PRICE_SCALE units.
 *
 *   r(τ) = 0                          τ ≥ τ_cut + τ_ramp
 *        = 1 − (τ − τ_cut) / τ_ramp   τ_cut ≤ τ < τ_cut + τ_ramp
 *        = 1                          τ < τ_cut
 *   IM(τ)  = 1/L_max + (1 − 1/L_max)·r
 *   MM(τ)  = mm_base + (1 − mm_base)·r
 *   cap(τ) = 1 / IM(τ)
 *
 * Rounding favors the protocol: r, IM and MM round up; cap rounds down.
 */
import { MathError, PRICE_SCALE, bpsToScale, divCeil } from "./fixed.ts";
import type { RiskParams } from "./params.ts";

export type DecayParams = Pick<RiskParams, "lMax" | "mmBaseBps" | "tauRamp" | "tauCut">;

export function decayProgress(tau: bigint, { tauCut, tauRamp }: Pick<DecayParams, "tauCut" | "tauRamp">): bigint {
  if (tauRamp <= 0n) throw new MathError("tau_ramp must be > 0");
  if (tau >= tauCut + tauRamp) return 0n;
  if (tau < tauCut) return PRICE_SCALE;
  return PRICE_SCALE - ((tau - tauCut) * PRICE_SCALE) / tauRamp;
}

/** 1/L_max in PRICE_SCALE units, rounded up. */
export function minImFrac(lMax: bigint): bigint {
  if (lMax < 1n) throw new MathError("L_max must be >= 1");
  return divCeil(PRICE_SCALE, lMax);
}

export function imFrac(tau: bigint, p: DecayParams): bigint {
  const base = minImFrac(p.lMax);
  return base + divCeil((PRICE_SCALE - base) * decayProgress(tau, p), PRICE_SCALE);
}

export function mmFrac(tau: bigint, p: DecayParams): bigint {
  const base = bpsToScale(p.mmBaseBps);
  return base + divCeil((PRICE_SCALE - base) * decayProgress(tau, p), PRICE_SCALE);
}

/** Max leverage at τ in PRICE_SCALE units (10x = 10_000_000). */
export function leverageCap(tau: bigint, p: DecayParams): bigint {
  return (PRICE_SCALE * PRICE_SCALE) / imFrac(tau, p);
}

export type DecayPhase = "full" | "ramp" | "cutoff" | "expired";

export function decayPhase(tau: bigint, { tauCut, tauRamp }: Pick<DecayParams, "tauCut" | "tauRamp">): DecayPhase {
  if (tau <= 0n) return "expired";
  if (tau < tauCut) return "cutoff";
  if (tau < tauCut + tauRamp) return "ramp";
  return "full";
}

/** Evenly spaced [τ, cap] samples from tauStart down to 0, for charts. */
export function sampleCapCurve(tauStart: bigint, points: number, p: DecayParams): Array<[bigint, bigint]> {
  if (points < 2) throw new MathError("need >= 2 points");
  const n = BigInt(points - 1);
  const out: Array<[bigint, bigint]> = [];
  for (let i = 0n; i <= n; i++) {
    const tau = tauStart - (tauStart * i) / n;
    out.push([tau, leverageCap(tau, p)]);
  }
  return out;
}
