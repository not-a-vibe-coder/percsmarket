/**
 * Keeps the Render backend awake by pinging its health routes every few minutes
 * (free Render services sleep after ~15 min idle).
 *
 *   bun scripts/ping-render.ts                 # every 5 min, forever
 *   bun scripts/ping-render.ts --once          # one ping, then exit
 *   RENDER_URL=https://… PING_EVERY_MIN=10 bun scripts/ping-render.ts
 *
 * Stop with Ctrl+C.
 */
const BASE = (process.env.RENDER_URL ?? "https://percsmarket.onrender.com").replace(/\/$/, "");
const EVERY_MIN = Number(process.env.PING_EVERY_MIN ?? 5);
const PATHS = ["/health", "/verifier/health"];
const TIMEOUT_MS = 90_000; // a cold start can take a minute

async function ping(path: string) {
  const t0 = performance.now();
  try {
    const r = await fetch(BASE + path, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { "user-agent": "percsmarket-keepalive" } });
    return `${path} ${r.status} ${Math.round(performance.now() - t0)}ms`;
  } catch (e) {
    return `${path} FAILED after ${Math.round(performance.now() - t0)}ms (${e instanceof Error ? e.message : String(e)})`;
  }
}

async function round() {
  const results = await Promise.all(PATHS.map(ping));
  console.log(`${new Date().toISOString()}  ${results.join("  |  ")}`);
}

await round();
if (!process.argv.includes("--once")) {
  console.log(`Pinging ${BASE} every ${EVERY_MIN} min. Ctrl+C to stop.`);
  setInterval(round, EVERY_MIN * 60_000);
}
