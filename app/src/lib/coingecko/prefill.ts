/**
 * "Make a market" links from the trending strip → /create pre-filled.
 *   /create?cg=coin:<id>&label=BONK&h=168
 *   /create?cg=sol:<mint>:<pool>&label=WIF&h=24
 * The strike isn't in the link: the form picks the model's 50% strike once
 * CoinGecko volatility loads (so it's never stale or invented).
 */
import type { TrendCard } from "./types";
import type { CgSubject } from "./useInsight";

const COIN_ID = /^[a-z0-9][a-z0-9._-]{0,99}$/;
const SOL = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export interface Prefill {
  subject: CgSubject;
  label: string;
  /** Hours until the suggested expiry. */
  hours: number;
}

/** Suggested expiry: a day for pools under 48h old, 3 days for other pools, a week for listed coins. */
export function suggestedHours(c: Pick<TrendCard, "kind" | "createdAt">, now: number) {
  if (c.kind === "coin") return 168;
  return c.createdAt !== null && now - c.createdAt < 48 * 3600 ? 24 : 72;
}

export function prefillHref(c: TrendCard, now: number) {
  const q = new URLSearchParams();
  q.set("cg", c.kind === "coin" ? `coin:${c.id}` : `sol:${c.address}:${c.pool}`);
  q.set("label", c.symbol.slice(0, 20));
  q.set("h", String(suggestedHours(c, now)));
  return `/create?${q.toString()}`;
}

export function parsePrefill(p: { cg?: string | string[]; label?: string | string[]; h?: string | string[] }): Prefill | null {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const cg = one(p.cg);
  if (!cg) return null;
  const label = (one(p.label) ?? "").replace(/[^\w .$-]/g, "").slice(0, 20) || "token";
  const hNum = Number(one(p.h));
  const hours = Number.isInteger(hNum) && hNum >= 1 && hNum <= 24 * 90 ? hNum : 168;
  const [kind, a, b] = cg.split(":");
  if (kind === "coin" && a && COIN_ID.test(a) && b === undefined) return { subject: { kind: "coin", id: a }, label, hours };
  if (kind === "sol" && a && b && SOL.test(a) && SOL.test(b) && a !== b) return { subject: { kind: "onchain_token", address: a, pool: b }, label, hours };
  return null;
}
