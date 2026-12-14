import { afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { generateKeyPairSync, verify as edVerify, createPublicKey } from "node:crypto";
import { Keypair } from "@solana/web3.js";
import { hashSignal } from "@worldcoin/idkit-core/hashing";
import { app, worldNullifier } from "../src/main";

const realFetch = globalThis.fetch;
let worldReply: { status: number; body: unknown } = { status: 200, body: {} };
let forwarded: unknown = null;

beforeEach(() => {
  Bun.env.CREATOR_PASS_MODE = "worldid";
});
beforeAll(() => {
  const { privateKey } = generateKeyPairSync("ed25519");
  Bun.env.VERIFIER_PRIVATE_KEY = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  Bun.env.VERIFIER_PUBLIC_KEY = "VerifierPubkey1111111111111111111111111111";
  Bun.env.WORLD_APP_ID = "app_test";
  Bun.env.WORLD_RP_ID = "rp_test";
  Bun.env.WORLD_ENV = "staging";
  Bun.env.WORLD_RP_SIGNING_KEY = "0x" + "11".repeat(32);
  globalThis.fetch = (async (_url: string, init?: RequestInit) => {
    forwarded = JSON.parse(String(init?.body));
    return new Response(JSON.stringify(worldReply.body), { status: worldReply.status });
  }) as typeof fetch;
});
afterEach(() => {
  forwarded = null;
});

const post = (path: string, body: unknown) => app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const resultFor = (wallet: string, nullifier = "12345") => ({
  protocol_version: "4.0",
  nonce: "0x01",
  action: "percsmarket-creator",
  environment: "staging",
  responses: [{ identifier: "proof_of_human", signal_hash: hashSignal(wallet), proof: ["1", "2", "3", "4", "5"], nullifier, issuer_schema_id: 1, expires_at_min: 0 }],
});

describe("worldNullifier", () => {
  test("decimal (v4) and hex (v3) become 32-byte hex", () => {
    expect(worldNullifier("255")).toBe(`0x${"0".repeat(62)}ff`);
    expect(worldNullifier("0xFF")).toBe(`0x${"0".repeat(62)}ff`);
    expect(worldNullifier((1n << 256n).toString())).toBeNull();
    expect(worldNullifier("abc")).toBeNull();
    expect(worldNullifier(undefined)).toBeNull();
  });
});

describe("rp-context", () => {
  test("returns a signed context for the configured RP", async () => {
    const r = await post("/rp-context", {});
    expect(r.status).toBe(200);
    const b = await r.json();
    expect(b.rp_id).toBe("rp_test");
    expect(b.signature).toMatch(/^0x[0-9a-f]+$/i);
    expect(b.expires_at - b.created_at).toBe(300);
  });
});

describe("verify", () => {
  const wallet = Keypair.generate().publicKey.toBase58();

  test("rejects a proof made for another wallet", async () => {
    const other = Keypair.generate().publicKey.toBase58();
    const r = await post("/verify", { wallet, result: resultFor(other) });
    expect(r.status).toBe(400);
    expect((await r.json()).error.code).toBe("SIGNAL_MISMATCH");
    expect(forwarded).toBeNull();
  });

  test("forwards the result unchanged and signs the attestation", async () => {
    worldReply = { status: 200, body: { success: true, nullifier: "255", environment: "staging" } };
    const result = resultFor(wallet);
    const r = await post("/verify", { wallet, result });
    expect(r.status).toBe(200);
    expect(forwarded).toEqual(result);
    const b = await r.json();
    const nullifier = `0x${"0".repeat(62)}ff`;
    expect(b.nullifier_hash).toBe(nullifier);
    expect(b.message).toBe(`${wallet}:${nullifier}:${b.valid_until}`);
    const pub = createPublicKey(Bun.env.VERIFIER_PRIVATE_KEY!);
    expect(edVerify(null, Buffer.from(b.message), pub, Buffer.from(b.signature, "base64"))).toBe(true);
  });

  test("rejects proofs World refuses or from the wrong environment", async () => {
    worldReply = { status: 400, body: { success: false, code: "all_verifications_failed", detail: "bad proof" } };
    expect((await post("/verify", { wallet, result: resultFor(wallet) })).status).toBe(401);
    worldReply = { status: 200, body: { success: true, nullifier: "1", environment: "production" } };
    const r = await post("/verify", { wallet, result: resultFor(wallet) });
    expect((await r.json()).error.code).toBe("WRONG_ENVIRONMENT");
  });

  test("rejects the wrong action", async () => {
    const r = await post("/verify", { wallet, result: { ...resultFor(wallet), action: "other" } });
    expect((await r.json()).error.code).toBe("WRONG_ACTION");
  });
});

afterEach(() => void 0);
process.on("exit", () => (globalThis.fetch = realFetch));
