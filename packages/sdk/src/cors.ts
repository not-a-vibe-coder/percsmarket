/**
 * CORS allow-list with wildcards, for the hosted services.
 *   CORS_ORIGIN="http://localhost:3000,https://percsmarket.vercel.app,https://percsmarket-*.vercel.app"
 * `*` matches one run of letters, digits and dashes (never a dot), so
 * "https://percsmarket-*.vercel.app" covers every Vercel preview URL of the
 * project without also matching other people's domains.
 */
export const DEFAULT_CORS_ORIGINS = ["http://localhost:3000"];

export function parseOrigins(value: string | undefined): string[] {
  const list = (value ?? "").split(",").map((s) => s.trim().replace(/\/$/, "")).filter(Boolean);
  return list.length ? list : DEFAULT_CORS_ORIGINS;
}

export function originMatcher(patterns: string[]): (origin: string) => string | null {
  const regexes = patterns.map((p) => (p === "*" ? /^.*$/ : new RegExp(`^${p.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\/]/g, "\\$&")).join("[a-z0-9-]+")}$`, "i")));
  return (origin) => (origin && regexes.some((r) => r.test(origin)) ? origin : null);
}
