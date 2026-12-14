import { describe, expect, test } from "bun:test";
import { PRICE_SCALE } from "../src/math/fixed";
import { buy, priceYes } from "../src/math/amm";
import { OPENING_MAX, OPENING_MIN, openingPrice, tradeToPrice } from "../src/model/opening";

const USDC = 1_000_000n;
const seed = (n: bigint) => ({ rYes: n * USDC, rNo: n * USDC });
const abs = (x: bigint) => (x < 0n ? -x : x);

describe("tradeToPrice", () => {
  test("100 USDC seed → 31% YES buys NO and lands on 31%", () => {
    const t = tradeToPrice(seed(100n), 310_000n, 100n)!;
    expect(t.side).toBe("no");
    expect(abs(t.priceAfter - 310_000n)).toBeLessThanOrEqual(2n);
    // the fill is exactly what `buy` produces
    expect(buy(seed(100n), "no", t.usdcIn, 100n)).toEqual(t.fill);
    // closed form: x' = √(k·q/(1−q)) − S with q = 0.69 → ≈ 49.19 USDC, plus the 1% fee
    expect(Number(t.usdcIn) / 1e6).toBeCloseTo(49.19 / 0.99, 1);
  });

  test("moving up buys YES", () => {
    const t = tradeToPrice(seed(250n), 820_000n, 100n)!;
    expect(t.side).toBe("yes");
    expect(abs(priceYes(t.fill.pool) - 820_000n)).toBeLessThanOrEqual(2n);
  });

  test("no trade when already at the target", () => {
    expect(tradeToPrice(seed(100n), 500_000n, 100n)).toBeNull();
    expect(tradeToPrice(seed(100n), 500_001n, 100n)).toBeNull();
  });

  test("it is the smallest such buy", () => {
    const t = tradeToPrice(seed(100n), 700_000n, 100n)!;
    const less = buy(seed(100n), "yes", t.usdcIn - 1n, 100n);
    expect(priceYes(less.pool)).toBeLessThan(700_000n);
  });

  test("property: random pools and targets land within 2 units of the target", () => {
    let s = 42;
    const r = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    for (let i = 0; i < 1_000; i++) {
      const rYes = BigInt(Math.floor(10 + r() * 50_000)) * USDC;
      const rNo = BigInt(Math.floor(10 + r() * 50_000)) * USDC;
      const pool = { rYes, rNo };
      const target = OPENING_MIN + BigInt(Math.floor(r() * Number(OPENING_MAX - OPENING_MIN)));
      const fee = BigInt(Math.floor(r() * 300));
      const t = tradeToPrice(pool, target, fee);
      if (!t) {
        expect(abs(priceYes(pool) - target)).toBeLessThanOrEqual(1n);
        continue;
      }
      expect(t.usdcIn).toBeGreaterThan(0n);
      expect(abs(t.priceAfter - target)).toBeLessThanOrEqual(2n);
      expect(t.fill.pool.rYes * t.fill.pool.rNo).toBeGreaterThanOrEqual(rYes * rNo);
    }
  });

  test("rejects targets outside (0, 1)", () => {
    expect(() => tradeToPrice(seed(100n), 0n, 100n)).toThrow();
    expect(() => tradeToPrice(seed(100n), PRICE_SCALE, 100n)).toThrow();
  });
});

describe("openingPrice", () => {
  test("clamps model odds to [5%, 95%]", () => {
    expect(openingPrice(0.31)).toBe(310_000n);
    expect(openingPrice(0.01)).toBe(OPENING_MIN);
    expect(openingPrice(0.999)).toBe(OPENING_MAX);
    expect(openingPrice(0)).toBe(OPENING_MIN);
    expect(() => openingPrice(NaN)).toThrow();
  });
});
