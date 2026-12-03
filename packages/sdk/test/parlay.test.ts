import { describe, expect, test } from "bun:test";
import { PRICE_SCALE, USDC_UNIT } from "../src/math/fixed";
import { DEFAULT_PARAMS as P } from "../src/math/params";
import { cashOutValue, combinedOdds, legEntryPrice, potentialPayout, ticketOutcome, validateLegs, type LegInput } from "../src/math/parlay";

const leg = (market: string, mark: bigint, extra: Partial<LegInput> = {}): LegInput => ({
  market,
  side: "yes",
  entry: legEntryPrice("yes", mark, P.openSpreadBps),
  state: "open",
  mark,
  ...extra,
});

describe("parlay", () => {
  test("entry adds the open spread", () => {
    expect(legEntryPrice("yes", 500_000n, 30n)).toBe(503_000n);
    expect(legEntryPrice("no", 600_000n, 30n)).toBe(403_000n);
  });

  test("validateLegs guards count, duplicates, correlation and band", () => {
    expect(validateLegs([leg("a", 500_000n)], P)).toBe("TooFewLegs");
    expect(validateLegs([leg("a", 500_000n), leg("a", 500_000n)], P)).toBe("DuplicateLeg");
    expect(validateLegs([leg("a", 500_000n, { correlationTag: "x" }), leg("b", 500_000n, { correlationTag: "x" })], P)).toBe("CorrelatedLegs");
    expect(validateLegs([leg("a", 500_000n), leg("b", 980_000n)], P)).toBe("PriceOutOfBand");
    expect(validateLegs([leg("a", 500_000n), leg("b", 400_000n)], P)).toBeNull();
    expect(validateLegs(["a", "b", "c", "d", "e", "f"].map((m) => leg(m, 500_000n)), P)).toBe("TooManyLegs");
  });

  test("two 50¢ legs pay about 4x minus edge", () => {
    const e = [500_000n, 500_000n];
    expect(potentialPayout(10n * USDC_UNIT, e, P)).toBe(38_000_000n);
    expect(combinedOdds(e)).toBe(4n * PRICE_SCALE);
  });

  test("payout is capped per ticket", () => {
    expect(potentialPayout(1_000n * USDC_UNIT, [60_000n, 60_000n], P)).toBe(P.maxPayoutPerTicket);
  });

  test("cash-out at entry marks loses the edge and spread only", () => {
    const legs = [leg("a", 500_000n), leg("b", 400_000n)].map((l) => ({ ...l, entry: l.mark }));
    // 10 USDC · 0.95 · 0.98
    expect(cashOutValue(10n * USDC_UNIT, legs, P)).toBe(9_310_000n);
  });

  test("a lost leg zeroes the ticket; won legs count as 1", () => {
    expect(cashOutValue(10n * USDC_UNIT, [leg("a", 500_000n), leg("b", 500_000n, { state: "lost" })], P)).toBe(0n);
    const withWon = cashOutValue(10n * USDC_UNIT, [leg("a", 500_000n, { state: "won" }), leg("b", 500_000n)], P);
    const allOpen = cashOutValue(10n * USDC_UNIT, [leg("a", 500_000n), leg("b", 500_000n)], P);
    expect(withWon).toBeGreaterThan(allOpen);
    expect(ticketOutcome([{ state: "won" }, { state: "void" }])).toBe("claimable");
    expect(ticketOutcome([{ state: "won" }, { state: "lost" }])).toBe("dead");
    expect(ticketOutcome([{ state: "open" }, { state: "won" }])).toBe("open");
  });

  test("property: cash-out never exceeds potential payout", () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    for (let i = 0; i < 2000; i++) {
      const n = 2 + Math.floor(rnd() * 4);
      const legs = Array.from({ length: n }, (_, k) => {
        const entryMark = BigInt(60_000 + Math.floor(rnd() * 880_000));
        const nowMark = BigInt(Math.floor(rnd() * 1_000_000));
        const l = leg(`m${k}`, entryMark);
        return { ...l, mark: nowMark, state: (rnd() < 0.15 ? "won" : "open") as LegInput["state"] };
      });
      const stake = BigInt(1 + Math.floor(rnd() * 500)) * USDC_UNIT;
      const payout = potentialPayout(stake, legs.map((l) => l.entry), P);
      expect(cashOutValue(stake, legs, P)).toBeLessThanOrEqual(payout);
    }
  });
});
