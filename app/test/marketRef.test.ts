import { describe, expect, test } from "bun:test";
import { marketModelRef } from "../src/lib/coingecko/marketRef";
import { gapNote } from "../src/components/trade/FairOdds";
import type { MarketView } from "../src/lib/chain/decode";

const base = { kind: "creator", feed: null, expiry: 2_000_000_000 } as unknown as MarketView;
const SOL_FEED = "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";

describe("marketModelRef", () => {
  test("creator market with a CoinGecko v1 reference", () => {
    const r = marketModelRef(base, { title: "t", category: "crypto", resolutionSource: "CoinGecko v1 · coin:bonk · < 0.0000231 USD" });
    expect(r).toMatchObject({ subject: { kind: "coin", id: "bonk" }, strike: 0.0000231, cmp: "lt", origin: "reference" });
  });

  test("creator market without one stays a plain creator market", () => {
    expect(marketModelRef(base, { title: "t", category: "sports", resolutionSource: "Official league site" })).toBeNull();
    expect(marketModelRef(base, null)).toBeNull();
    expect(marketModelRef(base, { title: "t", category: "crypto", resolutionSource: "CoinGecko v1 · coin:bonk · < 0.00002310 USD" })).toBeNull();
  });

  test("Pyth SOL feed maps to the CoinGecko solana coin with the on-chain strike", () => {
    const m = { ...base, kind: "feed", feed: { feedId: SOL_FEED, strike: 15_000_000_000n, expo: -8, cmp: "gt" } } as unknown as MarketView;
    expect(marketModelRef(m, null)).toMatchObject({ subject: { kind: "coin", id: "solana" }, strike: 150, cmp: "gt", origin: "pyth" });
  });

  test("unknown feeds get no model", () => {
    const m = { ...base, kind: "feed", feed: { feedId: "00".repeat(32), strike: 1n, expo: 0, cmp: "gt" } } as unknown as MarketView;
    expect(marketModelRef(m, null)).toBeNull();
  });
});

describe("gapNote", () => {
  test("plain-language gap", () => {
    expect(gapNote(0.62, 0.5).text).toBe("The market prices YES 12 pts above the volatility model.");
    expect(gapNote(0.3, 0.45).text).toBe("The market prices YES 15 pts below the volatility model.");
    expect(gapNote(0.5, 0.49).text).toBe("The market prices YES in line with the volatility model.");
  });
});

import { impliedOutcome } from "../src/lib/coingecko/marketRef";

describe("impliedOutcome", () => {
  test("follows the comparison exactly at the strike", () => {
    expect(impliedOutcome(1, 1, "gte")).toBe("yes");
    expect(impliedOutcome(1, 1, "gt")).toBe("no");
    expect(impliedOutcome(1, 1, "lte")).toBe("yes");
    expect(impliedOutcome(1, 1, "lt")).toBe("no");
    expect(impliedOutcome(0.0000232, 0.0000231, "gt")).toBe("yes");
    expect(impliedOutcome(0.000023, 0.0000231, "lt")).toBe("yes");
  });
});

import { pctToStrike, strikeReadout } from "../src/lib/coingecko/marketRef";

describe("strike readout", () => {
  test("signed distance and current outcome", () => {
    expect(pctToStrike(100, 112.3)).toBeCloseTo(12.3, 10);
    expect(strikeReadout(100, 112.3, "gte").text).toBe("+12.3% to strike · currently NO");
    expect(strikeReadout(0.00002, 0.000015, "lt").text).toBe("−25.0% to strike · currently NO");
    expect(strikeReadout(0.00001, 0.000015, "lt").text).toBe("+50.0% to strike · currently YES");
    expect(strikeReadout(1, 1.0001, "gte").text).toBe("At the strike · currently NO");
  });
});
