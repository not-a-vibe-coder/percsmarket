/**
 * Creator-pass verifier (stateless). It signs the ed25519 attestation
 * register_human checks on chain. Two modes (CREATOR_PASS_MODE):
 *   open (default) POST /pass { wallet } → a pass for that wallet. Its nullifier is
 *                  sha256(OPEN_PASS_DOMAIN + wallet), so each wallet has exactly one.
 *                  Spam protection is the on-chain bond, seed liquidity and the
 *                  open-markets cap per pass; /pass is also rate limited per IP.
 *   worldid        World ID 4.0 instead:
 *                  POST /rp-context → RP-signed context IDKit needs before it opens.
 *                  POST /verify     → checks the IDKit result with World's v4 API.
 *                  The proof's signal is the wallet address, so a proof only ever
 *                  mints a creator pass for the wallet that asked for it.
 */
import { Hono } from "hono";
import { cors } from "hono/cors";
import { createHash, createPrivateKey, sign } from "node:crypto";
import { signRequest } from "@worldcoin/idkit-core/signing";
import { hashSignal } from "@worldcoin/idkit-core/hashing";
import { PublicKey } from "@solana/web3.js";
import type { RpContextResponse, VerifyRequest } from "@percsmarket/sdk";
import { originMatcher, parseOrigins } from "@percsmarket/sdk/cors";

/** "0x" + 64 lowercase hex digits, or null if the value isn't a 32-byte hex number. */
export function canonicalNullifier(value: string): string | null {
  const hex = value.trim().toLowerCase().replace(/^0x/, "");
  if (!/^[0-9a-f]{1,64}$/.test(hex)) return null;
  return `0x${hex.padStart(64, "0")}`;
}

/** World ID 4.0 returns nullifiers as decimal field elements; 3.0 as 0x-hex. Normalise both. */
export function worldNullifier(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const v = value.trim();
  if (/^0x/i.test(v)) return canonicalNullifier(v);
  if (!/^\d+$/.test(v)) return null;
  const n = BigInt(v);
  return n < 1n << 256n ? canonicalNullifier(n.toString(16)) : null;
}

/** Domain separator for open-mode nullifiers; changing it would give every wallet a second pass. */
export const OPEN_PASS_DOMAIN = "percsmarket:creator-pass:open:v1:";

/** Open-mode nullifier: canonical 0x + 64 hex of sha256(domain + base58 wallet). Same wallet → same pass PDA. */
export function openPassNullifier(wallet: string): string {
  return canonicalNullifier(createHash("sha256").update(OPEN_PASS_DOMAIN + wallet, "utf8").digest("hex"))!;
}

/** UTF-8 `wallet:0x<64 lowercase hex>:valid_until`; register_human rebuilds exactly these bytes. */
export const attestationMessage = (wallet: string, nullifier: string, validUntil: number) => `${wallet}:${nullifier}:${validUntil}`;

export type PassMode = "open" | "worldid";
export const passMode = (): PassMode => (Bun.env.CREATOR_PASS_MODE?.trim().toLowerCase() === "worldid" ? "worldid" : "open");

// ── per-IP limit on /pass (in memory, per process) ──
export const PASS_RATE_WINDOW_MS = 60 * 60_000;
export const PASS_RATE_MAX = 10;
const passHits = new Map<string, number[]>();
export function takePassToken(ip: string, now = Date.now()): { ok: true } | { ok: false; retryAfter: number } {
  const recent = (passHits.get(ip) ?? []).filter((t) => now - t < PASS_RATE_WINDOW_MS);
  if (recent.length >= PASS_RATE_MAX) {
    passHits.set(ip, recent);
    return { ok: false, retryAfter: Math.ceil((recent[0]! + PASS_RATE_WINDOW_MS - now) / 1000) };
  }
  recent.push(now);
  passHits.set(ip, recent);
  if (passHits.size > 10_000) for (const [k, v] of passHits) if (!v.some((t) => now - t < PASS_RATE_WINDOW_MS)) passHits.delete(k);
  return { ok: true };
}
export const resetPassRateLimit = () => passHits.clear();
/** First X-Forwarded-For hop (set by Vercel/Render), else X-Real-IP. Spoofable by callers that bypass the proxies, so this is a speed bump, not identity. */
export const clientIp = (h: (k: string) => string | undefined) => h("x-forwarded-for")?.split(",")[0]?.trim() || h("x-real-ip")?.trim() || "unknown";

const env = (k: string) => Bun.env[k]?.trim() || undefined;
const config = () => {
  const rpId = env("WORLD_RP_ID");
  return {
    appId: env("WORLD_APP_ID"),
    rpId,
    signingKey: env("WORLD_RP_SIGNING_KEY"),
    action: env("WORLD_ACTION") ?? "percsmarket-creator",
    environment: (env("WORLD_ENV") ?? "production") as "production" | "staging" | "sandbox",
    verifyUrl: env("WORLD_ID_VERIFY_URL") ?? (rpId ? `https://developer.world.org/api/v4/verify/${rpId}` : undefined),
    keyPem: env("VERIFIER_PRIVATE_KEY"),
    verifierPubkey: env("VERIFIER_PUBLIC_KEY"),
  };
};

export const app = new Hono();
app.use("/*", cors({ origin: originMatcher(parseOrigins(Bun.env.CORS_ORIGIN)), allowMethods: ["GET", "POST"], allowHeaders: ["content-type"] }));

app.get("/health", (c) => c.json({ ok: true, service: "verifier" }));

/** Public bits the frontend needs: the pass mode, and in worldid mode what IDKit needs to open. */
app.get("/config", (c) => {
  const k = config();
  const mode = passMode();
  const signer = !!(k.keyPem && k.verifierPubkey);
  return c.json({
    mode,
    app_id: k.appId ?? null,
    action: k.action,
    environment: k.environment,
    enabled: mode === "open" ? signer : !!(k.appId && k.rpId && k.signingKey && signer),
  });
});

function attest(k: ReturnType<typeof config>, wallet: string, nullifier: string) {
  const validUntil = Math.floor(Date.now() / 1000) + Number(env("ATTESTATION_TTL_SECONDS") ?? 300);
  const message = attestationMessage(wallet, nullifier, validUntil);
  const signature = sign(null, Buffer.from(message, "utf8"), createPrivateKey(k.keyPem!)).toString("base64");
  return { signature, message, nullifier_hash: nullifier, valid_until: validUntil, verifier_pubkey: k.verifierPubkey! };
}

/** Open mode: a wallet-bound creator pass, no proof of personhood. */
app.post("/pass", async (c) => {
  if (passMode() !== "open") return c.json({ error: { code: "WORLD_ID_REQUIRED", message: "Creator passes need World ID on this server" } }, 403);
  const k = config();
  if (!k.keyPem || !k.verifierPubkey) return c.json({ error: { code: "NOT_CONFIGURED", message: "Verifier is not configured" } }, 503);
  const body = await c.req.json<{ wallet?: string }>().catch(() => null);
  let wallet: string;
  try {
    wallet = new PublicKey(body?.wallet ?? "").toBase58();
  } catch {
    return c.json({ error: { code: "INVALID_WALLET", message: "wallet must be a Solana address" } }, 400);
  }
  const limit = takePassToken(clientIp((h) => c.req.header(h)));
  if (!limit.ok) {
    c.header("retry-after", String(limit.retryAfter));
    return c.json({ error: { code: "RATE_LIMITED", message: "Too many creator pass requests from this network. Try again later." } }, 429);
  }
  return c.json(attest(k, wallet, openPassNullifier(wallet)));
});

app.post("/rp-context", (c) => {
  if (passMode() !== "worldid") return c.json({ error: { code: "OPEN_MODE", message: "World ID is off; use POST /pass" } }, 404);
  const k = config();
  if (!k.rpId || !k.signingKey) return c.json({ error: { code: "NOT_CONFIGURED", message: "World ID is not configured" } }, 503);
  const s = signRequest({ signingKeyHex: k.signingKey, action: k.action, ttl: 300 });
  const body: RpContextResponse = { rp_id: k.rpId, nonce: s.nonce, created_at: s.createdAt, expires_at: s.expiresAt, signature: s.sig };
  return c.json(body);
});

type V4Item = { identifier?: string; signal_hash?: string; nullifier?: string };
type V4Result = { protocol_version?: string; action?: string; environment?: string; responses?: V4Item[] };

app.post("/verify", async (c) => {
  if (passMode() !== "worldid") return c.json({ error: { code: "OPEN_MODE", message: "World ID is off; use POST /pass" } }, 404);
  const k = config();
  if (!k.verifyUrl || !k.keyPem || !k.verifierPubkey) return c.json({ error: { code: "NOT_CONFIGURED", message: "Verifier is not configured" } }, 503);

  let body: VerifyRequest;
  try {
    body = await c.req.json<VerifyRequest>();
  } catch {
    return c.json({ error: { code: "INVALID_BODY", message: "Expected JSON body" } }, 400);
  }
  let wallet: string;
  try {
    wallet = new PublicKey(body.wallet ?? "").toBase58();
  } catch {
    return c.json({ error: { code: "INVALID_WALLET", message: "wallet must be a Solana address" } }, 400);
  }
  const result = body.result as V4Result | undefined;
  if (!result || typeof result !== "object" || !Array.isArray(result.responses) || !result.responses.length)
    return c.json({ error: { code: "INVALID_PROOF", message: "Missing World ID result" } }, 400);
  if (result.action !== k.action) return c.json({ error: { code: "WRONG_ACTION", message: "Proof is for a different action" } }, 400);

  // the proof must commit to this wallet
  const expected = hashSignal(wallet).toLowerCase();
  if (!result.responses.every((r) => r.signal_hash?.toLowerCase() === expected))
    return c.json({ error: { code: "SIGNAL_MISMATCH", message: "Proof was not made for this wallet" } }, 400);

  const res = await fetch(k.verifyUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(result) });
  const out = (await res.json().catch(() => null)) as { success?: boolean; nullifier?: string; environment?: string; code?: string; detail?: string; results?: Array<{ nullifier?: string }> } | null;
  if (!res.ok || !out?.success) {
    console.warn("world verify rejected", res.status, out?.code, out?.detail);
    return c.json({ error: { code: "PROOF_REJECTED", message: out?.detail ?? "World ID proof could not be verified" } }, 401);
  }
  if (out.environment && out.environment !== k.environment)
    return c.json({ error: { code: "WRONG_ENVIRONMENT", message: `Proof is from ${out.environment}, expected ${k.environment}` } }, 401);

  const nullifier = worldNullifier(out.nullifier ?? out.results?.[0]?.nullifier ?? result.responses[0]?.nullifier);
  if (!nullifier) return c.json({ error: { code: "INVALID_PROOF", message: "No usable nullifier in the verification" } }, 400);

  return c.json(attest(k, wallet, nullifier));
});

app.onError((err, c) => {
  console.error(err);
  return c.json({ error: { code: "INTERNAL", message: "Internal server error" } }, 500);
});
export default { port: Number(Bun.env.VERIFIER_PORT ?? Bun.env.PORT ?? 8788), fetch: app.fetch };
