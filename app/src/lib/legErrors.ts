/** Plain-language reasons a set of parlay legs is rejected (SDK validateLegs mirrors the program). */
import type { LegValidationError } from "@percsmarket/sdk";

export const LEG_WHY: Record<LegValidationError, string> = {
  TooFewLegs: "A parlay needs at least 2 legs. Add markets from the Markets page.",
  TooManyLegs: "Too many legs for one ticket.",
  DuplicateLeg: "Two legs from the same market can't go on one ticket.",
  CorrelatedLegs: "Two of these legs are in the same correlation group (for CoinGecko markets, the same category, e.g. two Meme markets), so they can't share a ticket. Remove one.",
  PriceOutOfBand: "One leg is priced too close to 0% or 100% to be a parlay leg.",
};
