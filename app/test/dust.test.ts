import { describe, expect, test } from "bun:test";
import { edgeAt, raggedClip, STOPS, ticketBg } from "../src/lib/dust";
import { sampleStops } from "../src/components/ui/coupon-dust-checkout";

describe("coupon dust helpers", () => {
  test("the ragged edge sweeps from left of the ticket to past its right side", () => {
    for (const v of [0, 0.5, 1]) {
      expect(edgeAt(v, 0, 0.3, 300)).toBeLessThan(0);
      expect(edgeAt(v, 1, 0.3, 300)).toBeGreaterThan(300);
    }
  });
  test("clip polygon has 13 edge points plus the two right corners", () => {
    const poly = raggedClip(0.5, 0.2, 200, 52);
    expect(poly.startsWith("polygon(")).toBe(true);
    expect(poly.split(",")).toHaveLength(15);
    expect(poly).toContain("202px 52px");
  });
  test("ticket faces use every stop; dust colours come from the same stops", () => {
    for (const k of ["yes", "no", "parlay"] as const) {
      const bg = ticketBg(STOPS[k]);
      for (const [, c] of STOPS[k]) expect(bg).toContain(c);
      expect(sampleStops(STOPS[k], 0)).toEqual(sampleStops(STOPS[k], -1));
    }
  });
});
