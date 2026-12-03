import { describe, expect, test } from "bun:test";
import { PRICE_SCALE } from "../src/math/fixed.ts";
import { DEFAULT_PARAMS as P } from "../src/math/params.ts";
import { decayPhase, decayProgress, imFrac, leverageCap, mmFrac, sampleCapCurve } from "../src/math/decay.ts";

const H = 3600n;

describe("decay schedule", () => {
  test("full leverage before the ramp", () => {
    expect(decayProgress(100n * H, P)).toBe(0n);
    expect(leverageCap(100n * H, P)).toBe(10n * PRICE_SCALE);
  });

  test("cap is exactly 1x at the cutoff and inside it", () => {
    expect(leverageCap(P.tauCut, P)).toBe(PRICE_SCALE);
    expect(leverageCap(P.tauCut - 1n, P)).toBe(PRICE_SCALE);
    expect(imFrac(0n, P)).toBe(PRICE_SCALE);
    expect(mmFrac(0n, P)).toBe(PRICE_SCALE);
  });

  test("midway through the ramp", () => {
    const tau = P.tauCut + P.tauRamp / 2n;
    expect(decayProgress(tau, P)).toBe(500_000n);
    // IM = 0.1 + 0.9 * 0.5 = 0.55 → cap ≈ 1.818x
    expect(imFrac(tau, P)).toBe(550_000n);
    expect(leverageCap(tau, P)).toBe(1_818_181n);
  });

  test("phases", () => {
    expect(decayPhase(100n * H, P)).toBe("full");
    expect(decayPhase(20n * H, P)).toBe("ramp");
    expect(decayPhase(1n * H, P)).toBe("cutoff");
    expect(decayPhase(0n, P)).toBe("expired");
  });

  test("property: IM >= MM and cap is monotone non-increasing as τ falls", () => {
    let prevCap = leverageCap(200n * H, P);
    for (let s = 200n * H; s >= 0n; s -= 997n) {
      expect(imFrac(s, P)).toBeGreaterThanOrEqual(mmFrac(s, P));
      const cap = leverageCap(s, P);
      expect(cap).toBeLessThanOrEqual(prevCap);
      expect(cap).toBeGreaterThanOrEqual(PRICE_SCALE);
      prevCap = cap;
    }
  });

  test("sampleCapCurve ends at τ = 0 with 1x", () => {
    const pts = sampleCapCurve(60n * H, 31, P);
    expect(pts.length).toBe(31);
    expect(pts[30]![0]).toBe(0n);
    expect(pts[30]![1]).toBe(PRICE_SCALE);
  });
});
