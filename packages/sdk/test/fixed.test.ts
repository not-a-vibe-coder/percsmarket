import { describe, expect, test } from "bun:test";
import { PRICE_SCALE, bpsToScale, divCeil, divFloor, sidePrice } from "../src/math/fixed.ts";

describe("fixed", () => {
  test("divFloor rounds toward -inf", () => {
    expect(divFloor(7n, 2n)).toBe(3n);
    expect(divFloor(-7n, 2n)).toBe(-4n);
    expect(divFloor(-6n, 2n)).toBe(-3n);
  });
  test("divCeil rounds toward +inf", () => {
    expect(divCeil(7n, 2n)).toBe(4n);
    expect(divCeil(-7n, 2n)).toBe(-3n);
    expect(divCeil(6n, 2n)).toBe(3n);
  });
  test("bpsToScale", () => {
    expect(bpsToScale(10_000n)).toBe(PRICE_SCALE);
    expect(bpsToScale(500n)).toBe(50_000n);
  });
  test("sidePrice", () => {
    expect(sidePrice("yes", 620_000n)).toBe(620_000n);
    expect(sidePrice("no", 620_000n)).toBe(380_000n);
    expect(() => sidePrice("yes", PRICE_SCALE + 1n)).toThrow();
  });
});
