/**
 * CoinGecko reference for long-tail price markets, stored in the question's
 * existing `resolutionSource` field (no schema change, so question hashes and
 * the deployed indexer's validation are untouched). Strict and versioned:
 *
 *   CoinGecko v1 · coin:<coin id> · ≥ 187 USD
 *   CoinGecko v1 · solana:<mint> · pool:<pool address> · ≥ 0.0000231 USD
 *
 * On-chain references pin the exact pool chosen at creation; resolution reads
 * that pool, never "whatever the top pool is now".
 *
 * `parseCgReference` returns null for anything that isn't exactly this format;
 * callers then treat the market as a plain creator market.
 */
import { QUESTION_LIMITS } from "./question";

export type RefCmp = "gt" | "gte" | "lt" | "lte";

export type CgReference =
  | { provider: "coingecko"; kind: "coin"; id: string; cmp: RefCmp; strike: number }
  | { provider: "coingecko"; kind: "onchain_token"; network: "solana"; address: string; pool: string; cmp: RefCmp; strike: number };

const PREFIX = "CoinGecko v1";
const SEP = " · ";
const CMP_SYMBOL: Record<RefCmp, string> = { gt: ">", gte: "≥", lt: "<", lte: "≤" };
const SYMBOL_CMP: Record<string, RefCmp> = { ">": "gt", "≥": "gte", "<": "lt", "≤": "lte" };

const COIN_ID = "[a-z0-9][a-z0-9._-]{0,99}";
const B58 = "[1-9A-HJ-NP-Za-km-z]{32,44}";
const STRIKE = "(?:0|[1-9][0-9]{0,21})(?:\\.[0-9]{1,40})?"; // up to ~1e22, down to 1e-40
const TAIL = `(>|≥|<|≤) (${STRIKE}) USD`;
const COIN_RE = new RegExp(`^${PREFIX}${SEP}coin:(${COIN_ID})${SEP}${TAIL}$`);
const TOKEN_RE = new RegExp(`^${PREFIX}${SEP}solana:(${B58})${SEP}pool:(${B58})${SEP}${TAIL}$`);

/**
 * Plain decimal for a positive number with every significant digit kept
 * (shortest round-trip form, never exponent notation): 0.0000231, 98765.4321.
 */
export function formatStrike(n: number): string {
  if (!(n > 0) || !Number.isFinite(n)) throw new Error("strike must be a positive finite number");
  const s = String(n);
  const m = /^(\d)(?:\.(\d+))?e([+-]\d+)$/.exec(s);
  if (!m) return s;
  const digits = m[1]! + (m[2] ?? "");
  const exp = Number(m[3]);
  if (exp < 0) return `0.${"0".repeat(-exp - 1)}${digits}`;
  return digits.length > exp + 1 ? `${digits.slice(0, exp + 1)}.${digits.slice(exp + 1)}` : digits + "0".repeat(exp + 1 - digits.length);
}

/** Canonical strike text, or null when it isn't one (e.g. "1.50", "01", "0"). */
function parseStrike(s: string): number | null {
  const n = Number(s);
  if (!(n > 0) || !Number.isFinite(n)) return null;
  return formatStrike(n) === s ? n : null;
}

export function formatCgReference(r: CgReference): string {
  const tail = `${CMP_SYMBOL[r.cmp]} ${formatStrike(r.strike)} USD`;
  const out = r.kind === "coin" ? [PREFIX, `coin:${r.id}`, tail].join(SEP) : [PREFIX, `solana:${r.address}`, `pool:${r.pool}`, tail].join(SEP);
  if (!parseCgReference(out)) throw new Error("reference does not fit the CoinGecko v1 format");
  if (out.length > QUESTION_LIMITS.resolutionSource) throw new Error("reference is longer than resolutionSource allows");
  return out;
}

export function parseCgReference(s: string | null | undefined): CgReference | null {
  if (typeof s !== "string" || s.length > QUESTION_LIMITS.resolutionSource) return null;
  let m = COIN_RE.exec(s);
  if (m) {
    const strike = parseStrike(m[3]!);
    return strike === null ? null : { provider: "coingecko", kind: "coin", id: m[1]!, cmp: SYMBOL_CMP[m[2]!]!, strike };
  }
  m = TOKEN_RE.exec(s);
  if (m) {
    const strike = parseStrike(m[4]!);
    if (strike === null || m[1] === m[2]) return null;
    return { provider: "coingecko", kind: "onchain_token", network: "solana", address: m[1]!, pool: m[2]!, cmp: SYMBOL_CMP[m[3]!]!, strike };
  }
  return null;
}
