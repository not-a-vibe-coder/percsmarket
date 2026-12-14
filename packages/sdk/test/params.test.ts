import { expect, test } from "bun:test";
import { DEFAULT_PARAMS, riskParamsFromChain } from "../src";

test("riskParamsFromChain maps on-chain units back to RiskParams", () => {
  const p = DEFAULT_PARAMS;
  const chain = {
    lMaxBps: 100_000, mmBaseBps: 500, tauRamp: p.tauRamp, tauCut: p.tauCut, twapWindow: 300, maxDevBps: 200,
    pBandLo: 30_000, pBandHi: 970_000, openSpreadBps: 30, borrowRateBps: 1, liqPenaltyBps: 250, keeperShareBps: 4_000,
    deleverGrace: 900, hBaseBps: 1_000, hVolBps: 2_000, hTimeBps: 7_000, hParlayBaseBps: 3_000, ammFeeBps: 100,
    oiCapMultBps: 5_000, skewCapBps: 0, maxLegs: 5, legPriceLo: 50_000, legPriceHi: 950_000, parlayEdgeBps: 500,
    cashoutSpreadBps: 200, maxPayout: p.maxPayoutPerTicket, maxExposureBps: 1_000, creatorBond: p.creatorBond,
    minSeedLiquidity: p.minSeedLiquidity, maxOpenMarkets: p.maxOpenMarkets, minTradingWindow: 3600, proposeWindow: p.proposeWindow,
    disputeWindow: p.disputeWindow, disputeBond: p.disputeBond, insuranceCutBps: 0, vaultWithdrawCooldown: p.vaultWithdrawCooldown,
    maxPublishLag: 60, maxConfBps: 100,
  };
  expect(riskParamsFromChain(chain as any)).toEqual(p);
});
