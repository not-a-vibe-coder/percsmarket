/**
 * Risk parameters. On-chain these live in `Config`; these are the
 * BACKEND.md §9 defaults, used for previews until Config is read from chain.
 */
import { USDC_UNIT } from "./fixed";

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
  /** Open (unresolved) markets one creator pass may have at a time. */
  maxOpenMarkets: number;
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
  maxOpenMarkets: 3,
  proposeWindow: 24n * HOUR,
  disputeWindow: 24n * HOUR,
  disputeBond: 50n * USDC_UNIT,
  vaultWithdrawCooldown: 24n * HOUR,
};

type ChainNum = { toString(): string } | number | bigint;
const big = (v: ChainNum) => BigInt(v.toString());

/**
 * Config.risk as decoded by Anchor (camelCase, BN/number fields) → RiskParams.
 * Price-scaled bands (p_band_lo, leg_price_lo, …) become bps.
 */
export function riskParamsFromChain(r: Record<string, ChainNum>): RiskParams {
  const toBps = (price: ChainNum) => big(price) / 100n;
  return {
    lMax: big(r.lMaxBps!) / 10_000n,
    mmBaseBps: big(r.mmBaseBps!),
    tauRamp: big(r.tauRamp!),
    tauCut: big(r.tauCut!),
    twapWindow: big(r.twapWindow!),
    maxDevBps: big(r.maxDevBps!),
    pBandLoBps: toBps(r.pBandLo!),
    pBandHiBps: toBps(r.pBandHi!),
    openSpreadBps: big(r.openSpreadBps!),
    borrowRateBpsPerHour: big(r.borrowRateBps!),
    liqPenaltyBps: big(r.liqPenaltyBps!),
    keeperShareBps: big(r.keeperShareBps!),
    deleverGrace: big(r.deleverGrace!),
    hBaseBps: big(r.hBaseBps!),
    hVolBps: big(r.hVolBps!),
    hTimeBps: big(r.hTimeBps!),
    hParlayBaseBps: big(r.hParlayBaseBps!),
    ammFeeBps: big(r.ammFeeBps!),
    oiCapMultBps: big(r.oiCapMultBps!),
    maxLegs: Number(r.maxLegs!),
    legBandLoBps: toBps(r.legPriceLo!),
    legBandHiBps: toBps(r.legPriceHi!),
    parlayEdgeBps: big(r.parlayEdgeBps!),
    cashoutSpreadBps: big(r.cashoutSpreadBps!),
    maxPayoutPerTicket: big(r.maxPayout!),
    maxExposurePerMarketBps: big(r.maxExposureBps!),
    creatorBond: big(r.creatorBond!),
    minSeedLiquidity: big(r.minSeedLiquidity!),
    maxOpenMarkets: Number(r.maxOpenMarkets!),
    proposeWindow: big(r.proposeWindow!),
    disputeWindow: big(r.disputeWindow!),
    disputeBond: big(r.disputeBond!),
    vaultWithdrawCooldown: big(r.vaultWithdrawCooldown!),
  };
}
