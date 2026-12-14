import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_MS, clientIp, guard, isSameSite, resetRateLimit, takeToken } from "../src/lib/coingecko/guard";

const req = (headers: Record<string, string>, url = "https://percs.example/api/cg/search?q=bonk") => new Request(url, { headers: { host: "percs.example", ...headers } });

beforeEach(() => resetRateLimit());
afterEach(() => delete process.env.CG_ALLOWED_HOSTS);

describe("same-site check", () => {
  test("allows our own pages", () => {
    expect(isSameSite(req({ referer: "https://percs.example/create" }), false)).toBe(true);
    expect(isSameSite(req({ origin: "https://percs.example" }), false)).toBe(true);
    expect(isSameSite(req({ "sec-fetch-site": "same-origin", referer: "https://percs.example/markets/x" }), false)).toBe(true);
    // Vercel forwards the public host
    expect(isSameSite(req({ "x-forwarded-host": "longtail.vercel.app", referer: "https://longtail.vercel.app/create" }), false)).toBe(true);
  });

  test("rejects other sites, missing headers and cross-site fetches", () => {
    expect(isSameSite(req({}), false)).toBe(false);
    expect(isSameSite(req({ referer: "https://evil.example/" }), false)).toBe(false);
    expect(isSameSite(req({ origin: "https://percs.example.evil.com" }), false)).toBe(false);
    expect(isSameSite(req({ "sec-fetch-site": "cross-site", referer: "https://percs.example/" }), false)).toBe(false);
    expect(isSameSite(req({ referer: "not a url" }), false)).toBe(false);
  });

  test("localhost only in development", () => {
    const r = req({ referer: "http://localhost:3000/create" });
    expect(isSameSite(r, true)).toBe(true);
    expect(isSameSite(r, false)).toBe(false);
    expect(isSameSite(req({ origin: "http://127.0.0.1:3000" }), true)).toBe(true);
  });

  test("extra hosts from CG_ALLOWED_HOSTS", () => {
    process.env.CG_ALLOWED_HOSTS = "preview.example, other.example:8443";
    expect(isSameSite(req({ referer: "https://preview.example/x" }), false)).toBe(true);
    expect(isSameSite(req({ referer: "https://other.example:8443/x" }), false)).toBe(true);
    expect(isSameSite(req({ referer: "https://nope.example/x" }), false)).toBe(false);
  });
});

describe("rate limit", () => {
  test("per-IP fixed window", () => {
    const t0 = 1_000_000;
    for (let i = 0; i < RATE_LIMIT_MAX; i++) expect(takeToken("1.1.1.1", t0).ok).toBe(true);
    const over = takeToken("1.1.1.1", t0 + 1_000);
    expect(over.ok).toBe(false);
    expect(over.retryAfter).toBe(59);
    expect(takeToken("2.2.2.2", t0 + 1_000).ok).toBe(true); // other IPs unaffected
    expect(takeToken("1.1.1.1", t0 + RATE_LIMIT_WINDOW_MS).ok).toBe(true); // new window
  });

  test("client IP from the first x-forwarded-for hop", () => {
    expect(clientIp(req({ "x-forwarded-for": "9.9.9.9, 10.0.0.1" }))).toBe("9.9.9.9");
    expect(clientIp(req({ "x-real-ip": "8.8.8.8" }))).toBe("8.8.8.8");
    expect(clientIp(req({}))).toBe("unknown");
  });
});

describe("guard()", () => {
  test("403 for foreign callers, 429 with Retry-After when over budget, null otherwise", async () => {
    const env = process.env as Record<string, string | undefined>;
    const prev = env.NODE_ENV;
    env.NODE_ENV = "production";
    try {
      const bad = guard(req({ referer: "https://evil.example/" }));
      expect(bad?.status).toBe(403);
      expect((await bad!.json()).error.code).toBe("FORBIDDEN");
      const ok = req({ referer: "https://percs.example/create", "x-forwarded-for": "3.3.3.3" });
      for (let i = 0; i < RATE_LIMIT_MAX; i++) expect(guard(ok)).toBeNull();
      const limited = guard(ok);
      expect(limited?.status).toBe(429);
      expect(limited?.headers.get("retry-after")).toMatch(/^\d+$/);
    } finally {
      env.NODE_ENV = prev;
    }
  });
});
