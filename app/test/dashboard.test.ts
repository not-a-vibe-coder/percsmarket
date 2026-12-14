import { describe, expect, test } from "bun:test";
import { PRICE_SCALE } from "@percsmarket/sdk";
import { expiryCalendar, marketStats, poolValue } from "../src/lib/dashboard";
import type { MarketView } from "../src/lib/chain/decode";

const NOW = 1_800_000_000;
const mk = (o: Partial<MarketView>): MarketView => ({ status: "trading", expiry: NOW + 3600, rYes: 100_000_000n, rNo: 100_000_000n, spot: PRICE_SCALE / 2n, ...o }) as MarketView;

describe("dashboard aggregates", () => {
  test("a fresh 100/100 pool at 50% is worth $100", () => {
    expect(poolValue(mk({}))).toBe(100_000_000n);
  });
  test("stats count only live markets toward liquidity and pick the deepest", () => {
    const deep = mk({ rYes: 400_000_000n, rNo: 400_000_000n, expiry: NOW + 5 * 86_400 });
    const s = marketStats([mk({}), deep, mk({ status: "resolved" }), mk({ expiry: NOW - 10 })], NOW);
    expect(s.live).toBe(2);
    expect(s.liquidity).toBe(500_000_000n);
    expect(s.closing24h).toBe(1);
    expect(s.resolved).toBe(1);
    expect(s.resolving).toBe(1);
    expect(s.deepest).toBe(deep);
    expect(s.closingSoon[0]!.expiry).toBe(NOW + 3600);
  });
  test("calendar starts on Monday, spans two weeks, marks today and counts expiries", () => {
    const cal = expiryCalendar([mk({ expiry: NOW + 60 }), mk({ expiry: NOW + 60, status: "resolved" })], NOW);
    expect(cal).toHaveLength(14);
    expect(cal[0]!.weekday).toBe("Mon");
    const today = cal.find((d) => d.isToday)!;
    expect(today).toBeDefined();
    expect(cal.reduce((s, d) => s + d.count, 0)).toBe(1);
  });
});
