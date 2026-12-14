/**
 * Off-chain fair-odds model for price markets ("Will X be ≥ K at T?").
 *
 * Floats are fine here: this never touches on-chain math or money. It is a
 * reference model shown next to the pool price, not a price the protocol uses.
 *
 * Model: driftless lognormal. With spot S, strike K, annualized volatility σ and
 * time to expiry T (years):
 *   d2 = (ln(S/K) − σ²T/2) / (σ√T),   P(S_T ≥ K) = N(d2)
 */

export const SECONDS_PER_YEAR = 365 * 86_400; // crypto trades every day

/** Standard normal CDF via a Chebyshev erfc fit (fractional error < 1.2e-7: ample for display odds). */
export function normCdf(x: number): number {
  if (Number.isNaN(x)) return NaN;
  if (x === Infinity) return 1;
  if (x === -Infinity) return 0;
  return 0.5 * erfc(-x / Math.SQRT2);
}

function erfc(x: number): number {
  // Numerical Recipes `erfcc`.
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const r =
    t *
    Math.exp(
      -z * z -
        1.26551223 +
        t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))),
    );
  return x >= 0 ? r : 2 - r;
}

/** Inverse standard normal CDF (Acklam's algorithm, refined with one Halley step). */
export function normInv(p: number): number {
  if (!(p > 0 && p < 1)) {
    if (p === 0) return -Infinity;
    if (p === 1) return Infinity;
    return NaN;
  }
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425;
  let x: number;
  if (p < lo) {
    const q = Math.sqrt(-2 * Math.log(p));
    x = (((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!) / ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1);
  } else if (p > 1 - lo) {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    x = -(((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!) / ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1);
  } else {
    const q = p - 0.5;
    const r = q * q;
    x = ((((((a[0]! * r + a[1]!) * r + a[2]!) * r + a[3]!) * r + a[4]!) * r + a[5]!) * q) / (((((b[0]! * r + b[1]!) * r + b[2]!) * r + b[3]!) * r + b[4]!) * r + 1);
  }
  const e = normCdf(x) - p;
  const u = e * Math.sqrt(2 * Math.PI) * Math.exp((x * x) / 2);
  return x - u / (1 + (x * u) / 2);
}

// ── volatility ──

export interface VolEstimate {
  /** Annualized volatility (0.8 = 80%). */
  sigma: number;
  /** Number of log returns used. */
  returns: number;
  /** Median sampling interval, seconds. */
  periodSec: number;
  /** First and last timestamps of the window, unix seconds. */
  from: number;
  to: number;
}

/** Minimum log returns for a volatility estimate; fewer and we show "not enough data". */
export const MIN_RETURNS = 20;

/**
 * Realized volatility from `[unix seconds, price]` points: stdev of log returns
 * (sample, mean-adjusted), annualized by the median sampling interval.
 * Points with non-positive or non-finite prices are dropped. Null if there aren't
 * at least MIN_RETURNS returns.
 */
export function realizedVol(points: ReadonlyArray<readonly [number, number]>): VolEstimate | null {
  const pts = points.filter(([t, p]) => Number.isFinite(t) && Number.isFinite(p) && p > 0).slice().sort((a, b) => a[0] - b[0]);
  const rets: number[] = [];
  const gaps: number[] = [];
  for (let i = 1; i < pts.length; i++) {
    const dt = pts[i]![0] - pts[i - 1]![0];
    if (dt <= 0) continue;
    rets.push(Math.log(pts[i]![1] / pts[i - 1]![1]));
    gaps.push(dt);
  }
  if (rets.length < MIN_RETURNS) return null;
  const mean = rets.reduce((s, r) => s + r, 0) / rets.length;
  const variance = rets.reduce((s, r) => s + (r - mean) ** 2, 0) / (rets.length - 1);
  const periodSec = median(gaps);
  return { sigma: Math.sqrt(variance * (SECONDS_PER_YEAR / periodSec)), returns: rets.length, periodSec, from: pts[0]![0], to: pts[pts.length - 1]![0] };
}

function median(xs: number[]) {
  const s = xs.slice().sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/**
 * Which history to estimate volatility from, given time to expiry.
 * Short markets use recent hourly data; long ones use daily data over a longer window.
 */
export function historyWindow(horizonSec: number): { interval: "hourly" | "daily"; days: number } {
  const days = horizonSec / 86_400;
  if (days <= 3) return { interval: "hourly", days: 7 };
  if (days <= 30) return { interval: "hourly", days: 30 };
  return { interval: "daily", days: 180 };
}

// ── probability ──

export type Cmp = "gt" | "gte" | "lt" | "lte";

/**
 * Model probability that the price at expiry satisfies `cmp strike`.
 * Edge cases: T ≤ 0 or σ ≤ 0 → the outcome is today's comparison (0 or 1).
 * Always returns a number in [0, 1].
 */
export function probability(spot: number, strike: number, sigma: number, tYears: number, cmp: Cmp): number {
  if (!(spot > 0) || !(strike > 0) || !Number.isFinite(spot) || !Number.isFinite(strike)) throw new Error("spot and strike must be positive numbers");
  const above = cmp === "gt" || cmp === "gte";
  if (!(tYears > 0) || !(sigma > 0)) {
    const hit = cmp === "gt" ? spot > strike : cmp === "gte" ? spot >= strike : cmp === "lt" ? spot < strike : spot <= strike;
    return hit ? 1 : 0;
  }
  const sd = sigma * Math.sqrt(tYears);
  const d2 = (Math.log(spot / strike) - (sd * sd) / 2) / sd;
  const pAbove = clamp01(normCdf(d2));
  return above ? pAbove : clamp01(1 - pAbove);
}

/** Strike at which P(S_T ≥ K) = p under the same model. */
export function strikeForProbability(spot: number, sigma: number, tYears: number, p: number): number {
  const sd = sigma * Math.sqrt(Math.max(tYears, 0));
  if (!(sd > 0)) return spot;
  return spot * Math.exp(-(sd * sd) / 2 - sd * normInv(p));
}

/** Round to 3 significant figures: 187.43 → 187, 98,765 → 98,800, 0.000123456 → 0.000123. */
export function roundStrike(x: number): number {
  if (!(x > 0) || !Number.isFinite(x)) return x;
  const tick = 10 ** (Math.floor(Math.log10(x)) - 2);
  // integer-scaled rounding, then strip float noise (0.1 + 0.2 style) via toPrecision
  return Number((Math.round(x / tick) * tick).toPrecision(3));
}

export const SUGGESTED_PROBABILITIES = [0.9, 0.75, 0.5, 0.25, 0.1] as const;

export interface StrikeSuggestion {
  /** Probability the suggestion targets. */
  target: number;
  strike: number;
  /** Model P(S_T ≥ strike) at the rounded strike. */
  probAbove: number;
}

/** Strikes near the 90/75/50/25/10% "≥" probabilities, rounded, de-duplicated, ascending. */
export function suggestStrikes(spot: number, sigma: number, tYears: number, targets: readonly number[] = SUGGESTED_PROBABILITIES): StrikeSuggestion[] {
  const seen = new Set<number>();
  const out: StrikeSuggestion[] = [];
  for (const target of targets) {
    const strike = roundStrike(strikeForProbability(spot, sigma, tYears, target));
    if (!(strike > 0) || seen.has(strike)) continue;
    seen.add(strike);
    out.push({ target, strike, probAbove: probability(spot, strike, sigma, tYears, "gte") });
  }
  return out.sort((a, b) => a.strike - b.strike);
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
