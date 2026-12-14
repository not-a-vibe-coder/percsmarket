/**
 * Server-only CoinGecko Pro API client.
 *
 * - The key comes from `COINGECKO_API_KEY` and is only ever sent as the
 *   `x-cg-pro-api-key` header. It is never logged or returned to the browser.
 * - Responses are cached in memory for `ttl` seconds, and concurrent identical
 *   requests share one upstream call. `next.revalidate` lets Next's data
 *   cache keep them across server instances as well.
 * - Failures become a `CgError` with a stable code the routes map to HTTP.
 */

export const CG_BASE_URL = "https://pro-api.coingecko.com/api/v3";
const TIMEOUT_MS = 8_000;
const MAX_ENTRIES = 500;

export type CgErrorCode = "NO_KEY" | "UNAUTHORIZED" | "RATE_LIMITED" | "NOT_FOUND" | "BAD_REQUEST" | "TIMEOUT" | "UPSTREAM";

export class CgError extends Error {
  constructor(
    public code: CgErrorCode,
    message: string,
    public status: number,
  ) {
    super(message);
    this.name = "CgError";
  }
}

/** Seconds to cache each kind of data. */
export const TTL = { price: 60, search: 300, history: 600, meta: 3_600, settled: 86_400 } as const;

type Params = Record<string, string | number | boolean | undefined>;
type Entry = { exp: number; value?: unknown; pending?: Promise<unknown> };
const cache = new Map<string, Entry>();

/** Test hook: forget every cached response. */
export function clearCgCache() {
  cache.clear();
}

export function buildUrl(path: string, params: Params = {}) {
  const url = new URL(CG_BASE_URL + path);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, String(v));
  return url.toString();
}

function apiKey(): string {
  const key = process.env.COINGECKO_API_KEY?.trim();
  if (!key) throw new CgError("NO_KEY", "CoinGecko is not configured on this server (COINGECKO_API_KEY is missing).", 503);
  return key;
}

async function request<T>(url: string, ttl: number): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { accept: "application/json", "x-cg-pro-api-key": apiKey() },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      next: { revalidate: ttl },
    } as RequestInit);
  } catch (e) {
    if (e instanceof CgError) throw e;
    const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    throw new CgError(timedOut ? "TIMEOUT" : "UPSTREAM", timedOut ? "CoinGecko did not answer in time." : "Could not reach CoinGecko.", 504);
  }
  if (res.status === 401 || res.status === 403) throw new CgError("UNAUTHORIZED", "CoinGecko rejected this server's API key.", 502);
  if (res.status === 429) throw new CgError("RATE_LIMITED", "CoinGecko rate limit reached. Try again in a minute.", 429);
  if (res.status === 404) throw new CgError("NOT_FOUND", "CoinGecko has no data for that.", 404);
  if (res.status === 400 || res.status === 422) throw new CgError("BAD_REQUEST", "CoinGecko rejected the request parameters.", 400);
  if (!res.ok) throw new CgError("UPSTREAM", `CoinGecko returned HTTP ${res.status}.`, 502);
  try {
    return (await res.json()) as T;
  } catch {
    throw new CgError("UPSTREAM", "CoinGecko returned a response that isn't JSON.", 502);
  }
}

/** GET `path` with caching and in-flight dedupe. Errors are never cached. */
export function cgGet<T>(path: string, params: Params, ttl: number): Promise<T> {
  const url = buildUrl(path, params);
  const now = Date.now();
  const hit = cache.get(url);
  if (hit?.pending) return hit.pending as Promise<T>;
  if (hit && hit.exp > now) return Promise.resolve(hit.value as T);

  const pending = request<T>(url, ttl).then(
    (value) => {
      cache.set(url, { exp: Date.now() + ttl * 1000, value });
      return value;
    },
    (err) => {
      cache.delete(url);
      throw err;
    },
  );
  if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value!);
  cache.set(url, { exp: 0, pending });
  return pending;
}
