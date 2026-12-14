/**
 * Cheap protection for /api/cg/*: our key's quota is only for our own pages.
 *
 * - Same-site only: browsers send `Sec-Fetch-Site`, and `Origin`/`Referer` on
 *   our own fetches. A request is allowed when one of them says it came from
 *   this site's host (or localhost in development, or a host listed in
 *   `CG_ALLOWED_HOSTS`). Requests with none of them (curl, scripts) are refused.
 *   These headers can be forged by non-browser clients, so this stops casual
 *   hotlinking, not a determined abuser; the rate limit covers the rest.
 * - Rate limit: a fixed window per client IP, in memory. On serverless each
 *   instance counts separately, so the effective limit is per instance.
 */

export const RATE_LIMIT_WINDOW_MS = 60_000;
export const RATE_LIMIT_MAX = 90;
const MAX_TRACKED_IPS = 5_000;

type Bucket = { start: number; count: number };
const buckets = new Map<string, Bucket>();

/** Test hook. */
export function resetRateLimit() {
  buckets.clear();
}

export function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || req.headers.get("x-real-ip")?.trim() || "unknown";
}

/** True if this IP is still within its budget; counts the request. */
export function takeToken(ip: string, now = Date.now()): { ok: boolean; retryAfter: number } {
  let b = buckets.get(ip);
  if (!b || now - b.start >= RATE_LIMIT_WINDOW_MS) {
    if (!b && buckets.size >= MAX_TRACKED_IPS) {
      for (const [k, v] of buckets) if (now - v.start >= RATE_LIMIT_WINDOW_MS) buckets.delete(k);
      if (buckets.size >= MAX_TRACKED_IPS) buckets.delete(buckets.keys().next().value!);
    }
    b = { start: now, count: 0 };
    buckets.set(ip, b);
  }
  b.count++;
  return { ok: b.count <= RATE_LIMIT_MAX, retryAfter: Math.ceil((b.start + RATE_LIMIT_WINDOW_MS - now) / 1000) };
}

const hostOf = (url: string | null) => {
  if (!url) return null;
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return null;
  }
};

export function isSameSite(req: Request, dev = process.env.NODE_ENV !== "production"): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site === "cross-site" || site === "same-site") return false;
  const ownHost = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? hostOf(req.url) ?? "").toLowerCase();
  const from = hostOf(req.headers.get("origin")) ?? hostOf(req.headers.get("referer"));
  if (!from) return false;
  if (from === ownHost) return true;
  const name = from.split(":")[0]!;
  if (dev && (name === "localhost" || name === "127.0.0.1")) return true;
  const extra = (process.env.CG_ALLOWED_HOSTS ?? "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
  return extra.includes(from) || extra.includes(name);
}

const deny = (status: number, code: string, message: string, headers: Record<string, string> = {}) =>
  Response.json({ error: { code, message } }, { status, headers: { "cache-control": "no-store", ...headers } });

/** Null when the request may proceed; otherwise the response to return. */
export function guard(req: Request): Response | null {
  if (!isSameSite(req)) return deny(403, "FORBIDDEN", "This endpoint only serves Percsmarket pages.");
  const t = takeToken(clientIp(req));
  if (!t.ok) return deny(429, "RATE_LIMITED", "Too many requests. Try again in a minute.", { "retry-after": String(t.retryAfter) });
  return null;
}
