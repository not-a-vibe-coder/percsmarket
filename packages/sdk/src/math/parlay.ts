/**
 * Parlay pricing. Mirrors programs/percsmarket/src/math/parlay.rs. See BACKEND.md §10.
 * Rounding favors the protocol (payouts round down).
 */
import { BPS, MathError, PRICE_SCALE, bpsToScale, min, sidePrice, type Side } from "./fixed";
import type { RiskParams } from "./params";

export type LegState = "open" | "won" | "lost" | "void";

export interface LegInput {
  market: string;
  side: Side;
  /** Entry price, PRICE_SCALE units. */
  entry: bigint;
  state: LegState;
  /** Current mark (YES price) of the leg's market; used while open. */
  mark: bigint;
  correlationTag?: string;
}

export type ParlayParams = Pick<
  RiskParams,
  "maxLegs" | "legBandLoBps" | "legBandHiBps" | "parlayEdgeBps" | "cashoutSpreadBps" | "maxPayoutPerTicket" | "openSpreadBps"
>;

/** entry_i = side_price(mark_i) + open_spread. */
export function legEntryPrice(side: Side, mark: bigint, openSpreadBps: bigint): bigint {
  return sidePrice(side, mark) + bpsToScale(openSpreadBps);
}

export type LegValidationError = "TooFewLegs" | "TooManyLegs" | "DuplicateLeg" | "CorrelatedLegs" | "PriceOutOfBand";

/** Leg count, correlation guard and price band (§10.1). Null when valid. */
export function validateLegs(
  legs: Array<Pick<LegInput, "market" | "entry" | "correlationTag">>,
  p: Pick<ParlayParams, "maxLegs" | "legBandLoBps" | "legBandHiBps">,
): LegValidationError | null {
  if (legs.length < 2) return "TooFewLegs";
  if (legs.length > p.maxLegs) return "TooManyLegs";
  const markets = new Set<string>();
  const tags = new Set<string>();
  for (const l of legs) {
    if (markets.has(l.market)) return "DuplicateLeg";
    markets.add(l.market);
    if (l.correlationTag) {
      if (tags.has(l.correlationTag)) return "CorrelatedLegs";
      tags.add(l.correlationTag);
    }
    if (l.entry < bpsToScale(p.legBandLoBps) || l.entry > bpsToScale(p.legBandHiBps)) return "PriceOutOfBand";
  }
  return null;
}

/**
 * potential_payout = stake·(1 − edge) / Π entry_i, capped. Void legs excluded by the caller.
 * Each step floors, exactly like the on-chain version.
 */
export function potentialPayout(stake: bigint, entries: bigint[], p: Pick<ParlayParams, "parlayEdgeBps" | "maxPayoutPerTicket">): bigint {
  let v = (stake * (BPS - p.parlayEdgeBps)) / BPS;
  for (const e of entries) {
    if (e <= 0n) throw new MathError("entry must be > 0");
    v = (v * PRICE_SCALE) / e;
  }
  return min(v, p.maxPayoutPerTicket);
}

/** Combined decimal odds 1 / Π entry_i, PRICE_SCALE units. Display only. */
export function combinedOdds(entries: bigint[]): bigint {
  let num = PRICE_SCALE;
  let den = 1n;
  for (const e of entries) {
    if (e <= 0n) throw new MathError("entry must be > 0");
    num *= PRICE_SCALE;
    den *= e;
  }
  return num / den;
}

/**
 * Live cash-out (§10.4):
 *   cur_i = 1 won · 0 lost · side_price(mark_i) open; void legs drop out
 *   value = stake·(1 − edge)·Π(cur_i / entry_i)·(1 − cashout_spread)
 * Capped at the ticket's potential payout so cash-out ≤ payout always holds.
 */
export function cashOutValue(stake: bigint, legs: LegInput[], p: ParlayParams): bigint {
  let v = (stake * (BPS - p.parlayEdgeBps)) / BPS;
  const live: bigint[] = [];
  for (const l of legs) {
    if (l.state === "void") continue;
    if (l.state === "lost") return 0n;
    if (l.entry <= 0n) throw new MathError("entry must be > 0");
    v = (v * (l.state === "won" ? PRICE_SCALE : sidePrice(l.side, l.mark))) / l.entry;
    live.push(l.entry);
  }
  v = (v * (BPS - p.cashoutSpreadBps)) / BPS;
  return min(v, potentialPayout(stake, live, p));
}

export function ticketOutcome(legs: Array<Pick<LegInput, "state">>): "open" | "dead" | "claimable" {
  if (legs.some((l) => l.state === "lost")) return "dead";
  if (legs.every((l) => l.state === "won" || l.state === "void")) return "claimable";
  return "open";
}
