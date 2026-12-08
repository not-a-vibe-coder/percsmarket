import { PRICE_SCALE, USDC_UNIT, toNumber } from "@percsmarket/sdk";

/** USDC base units → "$1,234.56". */
export const usd = (x: bigint, digits = 2) =>
  `${x < 0n ? "-" : ""}$${Math.abs(toNumber(x, USDC_UNIT)).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;

/** Price (PRICE_SCALE) → "62¢". */
export const cents = (p: bigint) => `${Math.round(toNumber(p) * 100)}¢`;

/** Price (PRICE_SCALE) → "62%". */
export const pct = (p: bigint, digits = 0) => `${(toNumber(p) * 100).toFixed(digits)}%`;

export const shortAddr = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

/** "3d 4h", "5h 12m", "48s", or "expired". */
export function timeLeft(seconds: number) {
  if (seconds <= 0) return "expired";
  const d = Math.floor(seconds / 86_400);
  const h = Math.floor((seconds % 86_400) / 3_600);
  const m = Math.floor((seconds % 3_600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  if (m) return seconds % 60 ? `${m}m ${seconds % 60}s` : `${m}m`;
  return `${seconds}s`;
}

/** "12.5" (dollars, as typed) → base units; null when not a positive amount. */
export function parseUsd(input: string): bigint | null {
  const s = input.trim();
  if (!/^\d*(\.\d{0,6})?$/.test(s) || s === "" || s === ".") return null;
  const [whole = "0", frac = ""] = s.split(".");
  const v = BigInt(whole || "0") * USDC_UNIT + BigInt((frac + "000000").slice(0, 6));
  return v > 0n ? v : null;
}

export const ONE = PRICE_SCALE;
