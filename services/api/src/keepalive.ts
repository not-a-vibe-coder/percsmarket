/**
 * Self-ping so a Render free instance never idles out (it sleeps after 15 min
 * without inbound traffic). It calls the service's public URL, so the request
 * goes through Render's proxy and counts as traffic. Render sets
 * RENDER_EXTERNAL_URL automatically; KEEPALIVE_URL overrides it, and
 * KEEPALIVE_MINUTES=0 turns it off. The GitHub Actions workflow
 * (.github/workflows/keepalive.yml) is the outside backup that wakes it if it
 * ever does fall asleep.
 */
export function startKeepAlive(baseUrl: string | undefined, minutes = Number(Bun.env.KEEPALIVE_MINUTES ?? 10)) {
  if (!baseUrl || !(minutes > 0)) return null;
  const url = `${baseUrl.replace(/\/$/, "")}/health`;
  const timer = setInterval(async () => {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      if (!res.ok) console.warn(`keepalive: ${url} → ${res.status}`);
    } catch (e) {
      console.warn(`keepalive: ${url} failed`, e instanceof Error ? e.message : e);
    }
  }, minutes * 60_000);
  console.info(`keepalive: pinging ${url} every ${minutes} min`);
  return { stop: () => clearInterval(timer) };
}
