import { describe, expect, test } from "bun:test";
import { MAX_BARS, fillCandles } from "../src/lib/candles";

const c = (time: number, open: number, high: number, low: number, close: number) => ({ time, open, high, low, close });

describe("fillCandles", () => {
  test("gaps become flat dojis at the previous close; current bucket closes at live", () => {
    const out = fillCandles([c(0, 0.5, 0.6, 0.5, 0.55), c(900, 0.55, 0.6, 0.5, 0.52)], 300, 1_250, 0.58);
    expect(out.map((b) => b.time)).toEqual([0, 300, 600, 900, 1_200]);
    expect(out[1]).toEqual(c(300, 0.55, 0.55, 0.55, 0.55));
    expect(out[2]).toEqual(c(600, 0.55, 0.55, 0.55, 0.55));
    expect(out[3]).toEqual(c(900, 0.55, 0.6, 0.5, 0.52));
    expect(out[4]).toEqual(c(1_200, 0.52, 0.58, 0.52, 0.58));
  });
  test("no trades: one bar at the live price", () => {
    expect(fillCandles([], 3_600, 7_300, 0.4)).toEqual([c(7_200, 0.4, 0.4, 0.4, 0.4)]);
  });
  test("caps the window and carries the close from before it", () => {
    const out = fillCandles([c(0, 0.1, 0.2, 0.1, 0.2)], 300, 300 * (MAX_BARS + 50), 0.2);
    expect(out.length).toBe(MAX_BARS);
    expect(out[0]!.open).toBe(0.2);
  });
});
