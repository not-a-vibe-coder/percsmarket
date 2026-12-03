/**
 * Risk parameters. On-chain these live in `Config`; these are the
 * BACKEND.md §9 defaults, used for previews until Config is read from chain.
 */
import { USDC_UNIT } from "./fixed.ts";

const HOUR = 3600n;

export interface RiskParams {
  /** Max leverage, whole multiplier (10 = 10x). */
  lMax: bigint;
  mmBaseBps: bigint;
  /** Seconds. */
  tauRamp: bigint;
  tauCut: bigint;
  twapWindow: bigint;
  maxDevBps: bigint;
  pBandLoBps: bigint;
  pBandHiBps: bigint;
  openSpreadBps: bigint;
  /** 0.01%/h = 1 bps. */
  borrowRateBpsPerHour: bigint;
  liqPenaltyBps: bigint;
  keeperShareBps: bigint;
  deleverGrace: bigint;
  hBaseBps: bigint;
  hVolBps: bigint;
  hTimeBps: bigint;
  hParlayBaseBps: bigint;
  ammFeeBps: bigint;
  oiCapMultBps: bigint;
  maxLegs: number;
  legBandLoBps: bigint;
  legBandHiBps: bigint;
  parlayEdgeBps: bigint;
  cashoutSpreadBps: bigint;
  /** USDC base units. */
  maxPayoutPerTicket: bigint;
  maxExposurePerMarketBps: bigint;
  creatorBond: bigint;
  minSeedLiquidity: bigint;
  proposeWindow: bigint;
  disputeWindow: bigint;
  disputeBond: bigint;
  vaultWithdrawCooldown: bigint;
}

export const DEFAULT_PARAMS: RiskParams = {
  lMax: 10n,
  mmBaseBps: 500n,
  tauRamp: 48n * HOUR,
  tauCut: 6n * HOUR,
  twapWindow: 300n,
  maxDevBps: 200n,
  pBandLoBps: 300n,
  pBandHiBps: 9_700n,
  openSpreadBps: 30n,
  borrowRateBpsPerHour: 1n,
  liqPenaltyBps: 250n,
  keeperShareBps: 4_000n,
  deleverGrace: 15n * 60n,
  hBaseBps: 1_000n,
  hVolBps: 2_000n,
  hTimeBps: 7_000n,
  hParlayBaseBps: 3_000n,
  ammFeeBps: 100n,
  oiCapMultBps: 5_000n,
  maxLegs: 5,
  legBandLoBps: 500n,
  legBandHiBps: 9_500n,
  parlayEdgeBps: 500n,
  cashoutSpreadBps: 200n,
  maxPayoutPerTicket: 5_000n * USDC_UNIT,
  maxExposurePerMarketBps: 1_000n,
  creatorBond: 50n * USDC_UNIT,
  minSeedLiquidity: 100n * USDC_UNIT,
  proposeWindow: 24n * HOUR,
  disputeWindow: 24n * HOUR,
  disputeBond: 50n * USDC_UNIT,
  vaultWithdrawCooldown: 24n * HOUR,
};
