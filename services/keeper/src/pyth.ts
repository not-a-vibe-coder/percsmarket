/**
 * Feed-market resolution (BACKEND.md §11.1). The program wants a fully
 * verified PriceUpdateV2 for the market's feed with
 *   expiry ≤ publish_time ≤ expiry + max_publish_lag   and   conf/|price| ≤ max_conf_bps.
 * We take Pyth's first update at/after expiry from Hermes, walking forward
 * inside the lag window when an update's confidence band is too wide.
 */

/** Hermes needs an API key since the Pyth Core upgrade (Aug 26, 2026): Pyth Terminal → API key → PYTH_API_KEY. */
export const HERMES_URL = (Bun.env.HERMES_URL ?? "https://hermes.pyth.network").replace(/\/$/, "");
export const PYTH_API_KEY = Bun.env.PYTH_API_KEY ?? "";

export interface HermesUpdate {
  /** base64 accumulator update, the input to PythTransactionBuilder.addPostPriceUpdates */
  data: string;
  feedId: string;
  price: bigint;
  conf: bigint;
  expo: number;
  publishTime: number;
}

export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

const strip0x = (h: string) => h.replace(/^0x/i, "").toLowerCase();

export function feedIdHex(feedId: number[] | Uint8Array) {
  return Array.from(feedId, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Hermes' first update for `feedId` published at or after `timestamp`, or null if it doesn't exist yet. */
export async function fetchUpdateAt(feedId: string, timestamp: number, fetcher: Fetcher = fetch, hermes = HERMES_URL): Promise<HermesUpdate | null> {
  const id = strip0x(feedId);
  const headers: Record<string, string> = PYTH_API_KEY ? { authorization: `Bearer ${PYTH_API_KEY}` } : {};
  const res = await fetcher(`${hermes}/v2/updates/price/${timestamp}?ids[]=${id}&encoding=base64&parsed=true`, { headers });
  if (res.status === 404) return null; // not published yet
  if (res.status === 401 || res.status === 403) throw new Error(`hermes ${res.status}: set PYTH_API_KEY (Pyth Terminal API key)`);
  if (!res.ok) throw new Error(`hermes ${res.status}: ${await res.text()}`);
  const body = (await res.json()) as { binary: { data: string[] }; parsed: Array<{ id: string; price: { price: string; conf: string; expo: number; publish_time: number } }> };
  const p = body.parsed?.find((x) => strip0x(x.id) === id);
  const data = body.binary?.data?.[0];
  if (!p || !data) return null;
  return { data, feedId: id, price: BigInt(p.price.price), conf: BigInt(p.price.conf), expo: p.price.expo, publishTime: p.price.publish_time };
}

export const confOk = (u: Pick<HermesUpdate, "price" | "conf">, maxConfBps: number) => {
  const abs = u.price < 0n ? -u.price : u.price;
  return u.conf * 10_000n <= abs * BigInt(maxConfBps);
};

export type FeedPlan =
  | { action: "wait"; seconds: number; reason: string }
  | { action: "post"; update: HermesUpdate }
  /** No update can satisfy the program before the lag window closes: fall back to finalize_market (Invalid) after the propose window. */
  | { action: "fallback"; reason: string };

/**
 * Decide what to do for a feed market at `now`. Walks Hermes forward from
 * expiry until it finds an update the program will accept.
 */
export async function planFeedResolution(
  m: { feedId: string; expo: number; expiry: number },
  risk: { maxPublishLag: number; maxConfBps: number },
  now: number,
  fetcher: Fetcher = fetch,
  hermes = HERMES_URL,
): Promise<FeedPlan> {
  if (now < m.expiry) return { action: "wait", seconds: m.expiry - now, reason: "before expiry" };
  const deadline = m.expiry + risk.maxPublishLag;
  let t = m.expiry;
  for (let i = 0; i < 12 && t <= deadline; i++) {
    const u = await fetchUpdateAt(m.feedId, t, fetcher, hermes);
    if (!u) {
      // Hermes hasn't seen a price at/after t yet: retry shortly unless the window is long gone
      return now > deadline + 300 ? { action: "fallback", reason: "no update published inside the lag window" } : { action: "wait", seconds: 10, reason: "update not on Hermes yet" };
    }
    if (u.publishTime > deadline) return { action: "fallback", reason: `first update after ${t} was published at ${u.publishTime}, past expiry + lag` };
    if (u.expo !== m.expo) return { action: "fallback", reason: `feed exponent ${u.expo} doesn't match the market's ${m.expo}` };
    if (confOk(u, risk.maxConfBps)) return { action: "post", update: u };
    t = u.publishTime + 1; // confidence too wide: try the next update in the window
  }
  return { action: "fallback", reason: "no update with an acceptable confidence band inside the lag window" };
}

// ── Sponsored price accounts (free, no API key) ────────────────────────────
// Pyth keeps PriceUpdateV2 accounts for major feeds (SOL, BTC, ETH, …) fully
// verified and refreshed every ~10–20 s on devnet and mainnet, at a PDA of the
// push-oracle program. The program accepts them as-is (owner = receiver).

export interface PriceUpdateView {
  verified: boolean;
  feedId: string;
  price: bigint;
  conf: bigint;
  expo: number;
  publishTime: number;
}

/** Decode a PriceUpdateV2 account (same layout the program parses). */
export function readPriceUpdate(data: Uint8Array): PriceUpdateView | null {
  const b = Buffer.from(data);
  if (b.length < 8 + 32 + 1) return null;
  const tag = b[8 + 32];
  // Full = 1 (no payload); Partial = 0 + num_signatures byte
  let o = 8 + 32 + (tag === 1 ? 1 : 2);
  if (b.length < o + 32 + 8 + 8 + 4 + 8) return null;
  const feedId = b.subarray(o, o + 32).toString("hex");
  o += 32;
  return {
    verified: tag === 1,
    feedId,
    price: b.readBigInt64LE(o),
    conf: b.readBigUInt64LE(o + 8),
    expo: b.readInt32LE(o + 16),
    publishTime: Number(b.readBigInt64LE(o + 20)),
  };
}

export type SponsoredPlan =
  | { action: "resolve" }
  /** the next refresh should land inside the window: look again in `seconds` */
  | { action: "poll"; seconds: number }
  /** the sponsored account can't be used for this market: try Hermes / fallback */
  | { action: "skip"; reason: string };

export function planSponsored(
  m: { feedId: string; expo: number; expiry: number },
  risk: { maxPublishLag: number; maxConfBps: number },
  now: number,
  u: PriceUpdateView | null,
): SponsoredPlan {
  if (!u) return { action: "skip", reason: "no sponsored account for this feed" };
  if (!u.verified) return { action: "skip", reason: "sponsored account is not fully verified" };
  if (u.feedId !== strip0x(m.feedId) || u.expo !== m.expo) return { action: "skip", reason: "sponsored account is for another feed/exponent" };
  const deadline = m.expiry + risk.maxPublishLag;
  if (u.publishTime < m.expiry) {
    return now > deadline ? { action: "skip", reason: "sponsored feed stalled through the lag window" } : { action: "poll", seconds: 2 };
  }
  if (u.publishTime > deadline) return { action: "skip", reason: "sponsored feed moved past expiry + lag before we resolved" };
  if (!confOk(u, risk.maxConfBps)) return u.publishTime + 5 <= deadline ? { action: "poll", seconds: 2 } : { action: "skip", reason: "confidence band too wide" };
  return { action: "resolve" };
}
