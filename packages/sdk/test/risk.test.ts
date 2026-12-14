import { describe, expect, test } from "bun:test";
import { ELEVATED_LEVERAGE_CAP, HIGH_LEVERAGE_CAP, LIQUIDITY_CRITICAL_USD, LIQUIDITY_THIN_USD, POOL_YOUNG_DAYS, VOL_EXTREME, VOL_HIGH, VOLUME_THIN_USD, assessRisk, type RiskInputs } from "../src/model/risk";

const NOW = 1_800_000_000;
const healthy: RiskInputs = { kind: "onchain_token", liquidityUsd: 5_000_000, volume24hUsd: 2_000_000, sigma: 0.9, poolCreatedAt: NOW - 400 * 86_400 };

describe("risk tiers", () => {
  test("deep, liquid, normal-vol pool → no extra cap", () => {
    expect(assessRisk(healthy, NOW)).toEqual({ tier: "normal", leverageCap: null, reasons: [] });
  });

  test("thin liquidity, high vol, low volume or a young pool → elevated (3x)", () => {
    for (const patch of [{ liquidityUsd: LIQUIDITY_THIN_USD - 1 }, { sigma: VOL_HIGH + 0.01 }, { volume24hUsd: VOLUME_THIN_USD - 1 }, { poolCreatedAt: NOW - (POOL_YOUNG_DAYS * 86_400 - 1) }]) {
      const r = assessRisk({ ...healthy, ...patch }, NOW);
      expect(r.tier).toBe("elevated");
      expect(r.leverageCap).toBe(ELEVATED_LEVERAGE_CAP);
      expect(r.reasons.length).toBe(1);
    }
  });

  test("very thin liquidity or extreme vol → high (1x), most severe reason first", () => {
    const r = assessRisk({ ...healthy, liquidityUsd: LIQUIDITY_CRITICAL_USD - 1, volume24hUsd: 10 }, NOW);
    expect(r).toMatchObject({ tier: "high", leverageCap: HIGH_LEVERAGE_CAP });
    expect(r.reasons[0]).toMatch(/Very thin pool liquidity/);
    expect(r.reasons[1]).toMatch(/Thin 24h volume/);
    expect(assessRisk({ ...healthy, sigma: VOL_EXTREME + 0.1 }, NOW).leverageCap).toBe(1);
  });

  test("missing data is treated as risk, never as safe", () => {
    const r = assessRisk({ kind: "onchain_token", liquidityUsd: null, volume24hUsd: null, sigma: null, poolCreatedAt: null }, NOW);
    expect(r.tier).toBe("elevated");
    expect(r.reasons).toHaveLength(3);
  });

  test("listed coins ignore pool liquidity and age", () => {
    expect(assessRisk({ kind: "coin", liquidityUsd: null, volume24hUsd: 3e9, sigma: 0.6, poolCreatedAt: null }, NOW).tier).toBe("normal");
  });

  test("property: the cap never loosens as any input gets worse", () => {
    const capOf = (x: RiskInputs) => assessRisk(x, NOW).leverageCap ?? Infinity;
    for (const liq of [1e3, 4e4, 1e5, 3e5, 1e7])
      for (const sigma of [0.2, 1, 2, 4])
        for (const vol of [1e3, 5e4, 2e5, 1e8]) {
          const x: RiskInputs = { kind: "onchain_token", liquidityUsd: liq, volume24hUsd: vol, sigma, poolCreatedAt: NOW - 30 * 86_400 };
          expect(capOf({ ...x, liquidityUsd: liq / 10 })).toBeLessThanOrEqual(capOf(x));
          expect(capOf({ ...x, sigma: sigma * 2 })).toBeLessThanOrEqual(capOf(x));
          expect(capOf({ ...x, volume24hUsd: vol / 10 })).toBeLessThanOrEqual(capOf(x));
        }
  });
});
