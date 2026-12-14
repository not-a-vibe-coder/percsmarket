/** Shared JSON responses for the /api/cg route handlers. */
import { CgError } from "./client";

export const bad = (message: string) => Response.json({ error: { code: "BAD_REQUEST", message } }, { status: 400 });

/** Run `fn` and wrap its result as `{ data }`, or map a failure to `{ error }` with a real status. */
export async function respond<T>(fn: () => Promise<T>, cacheSeconds: number): Promise<Response> {
  try {
    const data = await fn();
    return Response.json({ data }, { headers: { "cache-control": `public, s-maxage=${cacheSeconds}, stale-while-revalidate=${cacheSeconds}` } });
  } catch (e) {
    if (e instanceof CgError) return Response.json({ error: { code: e.code, message: e.message } }, { status: e.status, headers: { "cache-control": "no-store" } });
    return Response.json({ error: { code: "INTERNAL", message: "Unexpected error while reading CoinGecko." } }, { status: 500, headers: { "cache-control": "no-store" } });
  }
}

/** A whole number within [min, max], or null. */
export function intParam(v: string | null, min: number, max: number): number | null {
  if (v === null || !/^\d+$/.test(v)) return null;
  const n = Number(v);
  return n >= min && n <= max ? n : null;
}
