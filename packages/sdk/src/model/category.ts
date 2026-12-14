/**
 * correlation_tag for CoinGecko markets, derived from the coin's CoinGecko
 * categories. The program refuses parlays with two legs sharing a non-zero tag
 * (BACKEND.md §10.1, `CorrelatedLegs`), so two Meme markets can't be stacked.
 *
 * Group = the first match in CATEGORY_PRIORITY (specific themes before the broad
 * "Solana Ecosystem"), else the coin itself, else the on-chain token itself.
 * Tag = sha256("percsmarket:corr:v1:" + group key), 32 bytes, deterministic.
 */

export interface CategoryGroup {
  key: string;
  label: string;
  /** CoinGecko category ids (from `categories_details[].id`) that map to this group. */
  ids: readonly string[];
}

export const CATEGORY_PRIORITY: readonly CategoryGroup[] = [
  { key: "meme", label: "Meme", ids: ["meme-token", "solana-meme-coins"] },
  { key: "ai", label: "AI", ids: ["artificial-intelligence", "ai-agents", "ai-meme-coins"] },
  { key: "gaming", label: "Gaming", ids: ["gaming"] },
  { key: "rwa", label: "RWA", ids: ["real-world-assets-rwa"] },
  { key: "defi", label: "DeFi", ids: ["decentralized-finance-defi"] },
  { key: "solana-ecosystem", label: "Solana Ecosystem", ids: ["solana-ecosystem"] },
];

export interface CorrelationGroup {
  /** Stable key that gets hashed, e.g. "category:meme", "coin:bonk", "token:solana:<mint>". */
  key: string;
  /** What the UI shows, e.g. "Meme". */
  label: string;
  source: "category" | "coin" | "token";
}

export function correlationGroup(categoryIds: readonly string[] | null | undefined, coin: { id: string; symbol: string } | null, token?: { mint: string; symbol: string }): CorrelationGroup | null {
  const ids = new Set(categoryIds ?? []);
  for (const g of CATEGORY_PRIORITY) if (g.ids.some((id) => ids.has(id))) return { key: `category:${g.key}`, label: g.label, source: "category" };
  if (coin) return { key: `coin:${coin.id}`, label: coin.symbol.toUpperCase(), source: "coin" };
  if (token) return { key: `token:solana:${token.mint}`, label: token.symbol.toUpperCase(), source: "token" };
  return null;
}

const TAG_PREFIX = "percsmarket:corr:v1:";

/** sha256 of the prefixed group key: the 32-byte `correlation_tag`. Never all zeros in practice. */
export async function correlationTag(groupKey: string): Promise<Uint8Array> {
  if (!groupKey) throw new Error("empty correlation group");
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(TAG_PREFIX + groupKey)));
}

export const tagHex = (tag: Uint8Array) => Array.from(tag, (b) => b.toString(16).padStart(2, "0")).join("");
