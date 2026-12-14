import { describe, expect, test } from "bun:test";
import { QUESTION_LIMITS, canonicalQuestion, questionHash, validateQuestion } from "../src/question";
import { formatCgReference, formatStrike, parseCgReference, type CgReference } from "../src/reference";

const MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const POOL = "6UmmUiYoBjSrhakAobJw8BvkmJtDVxaeBtbt7rxWo1mg";

const coin: CgReference = { provider: "coingecko", kind: "coin", id: "solana", cmp: "gte", strike: 187.5 };
const token: CgReference = { provider: "coingecko", kind: "onchain_token", network: "solana", address: MINT, pool: POOL, cmp: "lt", strike: 0.0000231 };

describe("CoinGecko reference in resolutionSource", () => {
  test("exact format for both kinds", () => {
    expect(formatCgReference(coin)).toBe("CoinGecko v1 · coin:solana · ≥ 187.5 USD");
    expect(formatCgReference(token)).toBe(`CoinGecko v1 · solana:${MINT} · pool:${POOL} · < 0.0000231 USD`);
  });

  test("format → parse round-trips identically", () => {
    for (const r of [coin, token]) expect(parseCgReference(formatCgReference(r))).toEqual(r);
    for (const cmp of ["gt", "gte", "lt", "lte"] as const) {
      for (const strike of [1e-12, 0.000012345678, 0.5, 1, 99_999.123456, 1e21 - 1, 123456789012345680000]) {
        for (const base of [coin, token]) {
          const r = { ...base, cmp, strike } as CgReference;
          expect(parseCgReference(formatCgReference(r))).toEqual(r);
        }
      }
    }
  });

  test("strikes keep every significant digit, never exponent notation", () => {
    expect(formatStrike(0.0000231)).toBe("0.0000231");
    expect(formatStrike(1.23456789e-9)).toBe("0.00000000123456789");
    expect(formatStrike(1e21)).toBe("1000000000000000000000");
    expect(formatStrike(2.5e21)).toBe("2500000000000000000000");
    expect(formatStrike(98765.4321)).toBe("98765.4321");
    expect(() => formatStrike(0)).toThrow();
    expect(() => formatStrike(-1)).toThrow();
    expect(() => formatStrike(NaN)).toThrow();
  });

  test("malformed strings return null", () => {
    const bad = [
      "",
      "Pyth SOL/USD price feed",
      "Official league site",
      "CoinGecko v2 · coin:solana · ≥ 187.5 USD", // unknown version
      "coingecko v1 · coin:solana · ≥ 187.5 USD",
      "CoinGecko v1 · coin:solana · >= 187.5 USD",
      "CoinGecko v1 · coin:solana · ≥ 187.50 USD", // non-canonical strike
      "CoinGecko v1 · coin:solana · ≥ 0187.5 USD",
      "CoinGecko v1 · coin:solana · ≥ 0 USD",
      "CoinGecko v1 · coin:solana · ≥ 1e-7 USD",
      "CoinGecko v1 · coin:solana · ≥ 187.5 usd",
      "CoinGecko v1 · coin:solana · ≥ 187.5 USD ",
      " CoinGecko v1 · coin:solana · ≥ 187.5 USD",
      "CoinGecko v1 · coin:Solana · ≥ 187.5 USD", // ids are lowercase
      "CoinGecko v1 · coin:../etc · ≥ 1 USD",
      "CoinGecko v1 · coin:solana · ≥ -1 USD",
      `CoinGecko v1 · solana:${MINT} · ≥ 1 USD`, // on-chain needs the pool
      `CoinGecko v1 · solana:${MINT} · pool:${MINT} · ≥ 1 USD`, // pool can't be the token
      `CoinGecko v1 · solana:${MINT}0OIl · pool:${POOL} · ≥ 1 USD`, // not base58
      `CoinGecko v1 · ethereum:${MINT} · pool:${POOL} · ≥ 1 USD`,
      `CoinGecko v1 · coin:solana · ≥ 1 USD · extra`,
    ];
    for (const s of bad) expect(parseCgReference(s)).toBeNull();
    expect(parseCgReference(undefined)).toBeNull();
    expect(parseCgReference(null)).toBeNull();
  });

  test("the longest possible reference fits resolutionSource and validates", () => {
    const longest: CgReference = { ...token, address: "1".repeat(44), pool: "2".repeat(44), cmp: "gte", strike: 123456789012.12345 };
    const longCoin: CgReference = { ...coin, id: "a".repeat(100), strike: 1.2345678901234567e-20 };
    for (const r of [longest, longCoin]) {
      const s = formatCgReference(r);
      expect(s.length).toBeLessThanOrEqual(QUESTION_LIMITS.resolutionSource);
      expect(validateQuestion({ title: "Will X be above $1?", category: "crypto", resolutionSource: s })).toEqual([]);
      // canonicalQuestion trims; the reference must survive it unchanged
      expect(JSON.parse(canonicalQuestion({ title: "t", category: "crypto", resolutionSource: s })).resolutionSource).toBe(s);
    }
  });

  test("existing question hashes are unchanged (golden values from main)", async () => {
    expect(await questionHash({ title: "Will SOL close above $300 on Dec 31?", category: "crypto", description: "Pyth SOL/USD close." })).toBe("7ba8d925e64c45f8794618eb3454d55fba93fdf4c7b8eac0a045d281d4244956");
    expect(await questionHash({ title: "Will SOL be above $150 at Dec 20, 12:00 PM UTC?", category: "crypto", resolutionSource: "Pyth SOL/USD price feed" })).toBe(
      "e2f1ab33ab28080831e0c5666ef9fbb9ff4493f38c404622d9943c1cbed06e20",
    );
  });
});
