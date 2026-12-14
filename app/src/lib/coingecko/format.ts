/** Display helpers for CoinGecko USD values (floats, display only). */

/** "$187.43", "$0.00002310": 4 significant digits below $1. */
export function usdPrice(n: number | null | undefined) {
  if (n === null || n === undefined || !Number.isFinite(n)) return "n/a";
  if (n >= 1) return `$${n.toLocaleString("en-US", { maximumFractionDigits: n >= 1000 ? 0 : 2 })}`;
  return `$${n.toLocaleString("en-US", { maximumSignificantDigits: 4 })}`;
}

/** "$1.2B", "$340k", "$950". */
export function usdCompact(n: number | null | undefined) {
  if (n === null || n === undefined || !Number.isFinite(n)) return "n/a";
  return `$${n.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 })}`;
}

/** 0.342 → "34%"; null → "n/a". */
export const prob = (p: number | null, digits = 0) => (p === null ? "n/a" : `${(p * 100).toFixed(digits)}%`);

/** Age in days/hours from a unix timestamp. */
export function age(createdAt: number | null, now: number) {
  if (createdAt === null) return "n/a";
  const d = Math.floor((now - createdAt) / 86_400);
  return d >= 1 ? `${d.toLocaleString("en-US")}d` : `${Math.max(0, Math.floor((now - createdAt) / 3_600))}h`;
}
