import { describe, expect, test } from "bun:test";
import { MIN_RETURNS, SECONDS_PER_YEAR, historyWindow, normCdf, normInv, probability, realizedVol, roundStrike, strikeForProbability, suggestStrikes, type Cmp } from "../src/model/fairOdds";

/** Deterministic PRNG so property tests are reproducible. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

describe("normal distribution", () => {
  test("known CDF values", () => {
    expect(normCdf(0)).toBeCloseTo(0.5, 7);
    expect(normCdf(1)).toBeCloseTo(0.8413447461, 6);
    expect(normCdf(-1)).toBeCloseTo(0.1586552539, 6);
    expect(normCdf(1.959963985)).toBeCloseTo(0.975, 6);
    expect(normCdf(-3)).toBeCloseTo(0.0013498980, 7);
    expect(normCdf(Infinity)).toBe(1);
    expect(normCdf(-Infinity)).toBe(0);
  });

  test("inverse CDF round-trips", () => {
    for (const p of [0.001, 0.01, 0.1, 0.25, 0.5, 0.75, 0.9, 0.99, 0.999]) expect(normCdf(normInv(p))).toBeCloseTo(p, 6);
    expect(normInv(0.5)).toBeCloseTo(0, 6);
    expect(normInv(0.975)).toBeCloseTo(1.959964, 4);
  });
});

describe("probability", () => {
  test("known value: S=100, K=100, σ=80%, T=1y → N(-0.4) = 0.344578", () => {
    expect(probability(100, 100, 0.8, 1, "gte")).toBeCloseTo(0.3445783, 5);
    expect(probability(100, 100, 0.8, 1, "lt")).toBeCloseTo(1 - 0.3445783, 5);
  });

  test("known value: S=150, K=200, σ=60%, T=30d", () => {
    const T = 30 / 365;
    const sd = 0.6 * Math.sqrt(T);
    const d2 = (Math.log(150 / 200) - (sd * sd) / 2) / sd;
    expect(probability(150, 200, 0.6, T, "gt")).toBeCloseTo(normCdf(d2), 12);
    expect(probability(150, 200, 0.6, T, "gt")).toBeCloseTo(0.0393, 3);
  });

  test("edge cases clamp to today's comparison", () => {
    expect(probability(10, 9, 0.5, 0, "gte")).toBe(1);
    expect(probability(10, 11, 0.5, 0, "gte")).toBe(0);
    expect(probability(10, 10, 0, 1, "gte")).toBe(1);
    expect(probability(10, 10, 0, 1, "gt")).toBe(0);
    expect(probability(10, 10, 0, 1, "lte")).toBe(1);
    expect(probability(10, 10, 0, 1, "lt")).toBe(0);
    expect(probability(10, 11, 0.5, -5, "lt")).toBe(1);
    expect(() => probability(0, 1, 0.5, 1, "gte")).toThrow();
    expect(() => probability(1, -1, 0.5, 1, "gte")).toThrow();
  });

  test("tiny-priced tokens behave like any other (scale invariance)", () => {
    expect(probability(0.00002, 0.00003, 1.2, 0.1, "gte")).toBeCloseTo(probability(2, 3, 1.2, 0.1, "gte"), 12);
  });

  test("property: in [0,1], monotone non-increasing in K for ≥, complementary for ≤", () => {
    const r = rng(7);
    for (let i = 0; i < 2_000; i++) {
      const S = 10 ** (r() * 10 - 6);
      const sigma = r() * 4;
      const T = r() * 2;
      const k1 = S * Math.exp((r() - 0.5) * 4);
      const k2 = k1 * (1 + r());
      for (const cmp of ["gt", "gte", "lt", "lte"] as Cmp[]) {
        const p = probability(S, k1, sigma, T, cmp);
        expect(p).toBeGreaterThanOrEqual(0);
        expect(p).toBeLessThanOrEqual(1);
      }
      expect(probability(S, k2, sigma, T, "gte")).toBeLessThanOrEqual(probability(S, k1, sigma, T, "gte") + 1e-12);
      expect(probability(S, k2, sigma, T, "lte")).toBeGreaterThanOrEqual(probability(S, k1, sigma, T, "lte") - 1e-12);
      if (sigma > 0 && T > 0) expect(probability(S, k1, sigma, T, "gte") + probability(S, k1, sigma, T, "lt")).toBeCloseTo(1, 12);
    }
  });
});

describe("realized volatility", () => {
  test("recovers a known hourly volatility from alternating returns", () => {
    // log returns alternate ±r, so the sample stdev is r·sqrt(n/(n-1))
    const r = 0.01;
    const n = 200;
    const pts: Array<[number, number]> = [[0, 100]];
    for (let i = 1; i <= n; i++) pts.push([i * 3_600, pts[i - 1]![1] * Math.exp(i % 2 ? r : -r)]);
    const v = realizedVol(pts)!;
    expect(v.returns).toBe(n);
    expect(v.periodSec).toBe(3_600);
    const mean = 0; // equal counts of ±r
    const sd = Math.sqrt((n * r * r - n * mean) / (n - 1));
    expect(v.sigma).toBeCloseTo(sd * Math.sqrt(SECONDS_PER_YEAR / 3_600), 10);
  });

  test("unsorted input, bad prices and duplicate timestamps are handled", () => {
    const pts: Array<[number, number]> = [];
    for (let i = 0; i <= 40; i++) pts.push([i * 86_400, 10 + (i % 3)]);
    const clean = realizedVol(pts)!;
    const messy = realizedVol([...pts.slice().reverse(), [5, 0], [6, -1], [7, NaN], [86_400, 11]])!;
    expect(clean.periodSec).toBe(86_400);
    expect(messy.sigma).toBeGreaterThan(0);
    expect(Number.isFinite(messy.sigma)).toBe(true);
  });

  test("constant price → zero vol; too little data → null", () => {
    const flat: Array<[number, number]> = Array.from({ length: 30 }, (_, i) => [i * 60, 5]);
    expect(realizedVol(flat)!.sigma).toBe(0);
    expect(realizedVol(flat.slice(0, MIN_RETURNS))).toBeNull();
    expect(realizedVol([])).toBeNull();
  });

  test("history window follows the horizon", () => {
    expect(historyWindow(3_600)).toEqual({ interval: "hourly", days: 7 });
    expect(historyWindow(10 * 86_400)).toEqual({ interval: "hourly", days: 30 });
    expect(historyWindow(90 * 86_400)).toEqual({ interval: "daily", days: 180 });
  });
});

describe("strikes", () => {
  test("rounding keeps 3 significant figures at any scale", () => {
    expect(roundStrike(187.43)).toBe(187);
    expect(roundStrike(98_765)).toBe(98_800);
    expect(roundStrike(0.000123456)).toBe(0.000123);
    expect(roundStrike(1.0051)).toBe(1.01);
    expect(roundStrike(0.07)).toBe(0.07);
  });

  test("strikeForProbability inverts probability", () => {
    const r = rng(11);
    for (let i = 0; i < 500; i++) {
      const S = 10 ** (r() * 8 - 5);
      const sigma = 0.05 + r() * 3;
      const T = 0.001 + r();
      const p = 0.02 + r() * 0.96;
      expect(probability(S, strikeForProbability(S, sigma, T, p), sigma, T, "gte")).toBeCloseTo(p, 5);
    }
  });

  test("suggestions are ascending, near their targets, and bracket spot", () => {
    const s = suggestStrikes(150, 0.7, 14 / 365);
    expect(s.length).toBe(5);
    for (let i = 1; i < s.length; i++) expect(s[i]!.strike).toBeGreaterThan(s[i - 1]!.strike);
    expect(s[0]!.target).toBe(0.9);
    expect(s[4]!.target).toBe(0.1);
    for (const x of s) expect(Math.abs(x.probAbove - x.target)).toBeLessThan(0.02);
    expect(s[0]!.strike).toBeLessThan(150);
    expect(s[4]!.strike).toBeGreaterThan(150);
  });

  test("tiny prices get tiny strikes, not zeros", () => {
    for (const x of suggestStrikes(0.0000231, 1.5, 7 / 365)) {
      expect(x.strike).toBeGreaterThan(0);
      expect(x.strike).toBeLessThan(0.001);
    }
  });

  test("zero vol collapses duplicate strikes", () => {
    expect(suggestStrikes(42, 0, 1).map((x) => x.strike)).toEqual([42]);
  });
});
