/** Aggregates for the dashboard tiles. Pure, and every price/value goes through @percsmarket/sdk. */
import { notional, sidePrice } from "@percsmarket/sdk";
import type { MarketView } from "./chain/decode";
import { isTrading } from "./markets";

/** USDC value of an AMM pool at its spot price: YES reserve × YES price + NO reserve × NO price. */
export const poolValue = (m: Pick<MarketView, "rYes" | "rNo" | "spot">) => notional(m.rYes, sidePrice("yes", m.spot)) + notional(m.rNo, sidePrice("no", m.spot));

export function marketStats(markets: MarketView[], now: number) {
  const live = markets.filter((m) => isTrading(m, now));
  const liquidity = live.reduce((s, m) => s + poolValue(m), 0n);
  const closing24h = live.filter((m) => m.expiry - now <= 86_400).length;
  const resolving = markets.filter((m) => m.status !== "resolved" && !isTrading(m, now)).length;
  const resolved = markets.filter((m) => m.status === "resolved").length;
  const deepest = live.reduce<MarketView | null>((best, m) => (!best || poolValue(m) > poolValue(best) ? m : best), null);
  const closingSoon = [...live].sort((a, b) => a.expiry - b.expiry);
  return { live: live.length, liquidity, closing24h, resolving, resolved, deepest, closingSoon };
}

export interface CalendarDay {
  /** Local midnight, unix seconds. */
  start: number;
  day: number;
  weekday: string;
  isToday: boolean;
  /** Markets (any status but resolved) expiring that day. */
  count: number;
}

/** Two weeks of days starting on this week's Monday (local time), with expiry counts. */
export function expiryCalendar(markets: Pick<MarketView, "expiry" | "status">[], now: number, weeks = 2): CalendarDay[] {
  const d = new Date(now * 1000);
  d.setHours(0, 0, 0, 0);
  const monday = new Date(d);
  monday.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return Array.from({ length: weeks * 7 }, (_, i) => {
    const day = new Date(monday);
    day.setDate(monday.getDate() + i);
    const start = Math.floor(day.getTime() / 1000);
    const next = new Date(day);
    next.setDate(day.getDate() + 1);
    const end = Math.floor(next.getTime() / 1000);
    return {
      start,
      day: day.getDate(),
      weekday: day.toLocaleDateString("en-US", { weekday: "short" }),
      isToday: day.getTime() === d.getTime(),
      count: markets.filter((m) => m.status !== "resolved" && m.expiry >= start && m.expiry < end).length,
    };
  });
}
