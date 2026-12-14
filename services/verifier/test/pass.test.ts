import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createPublicKey, generateKeyPairSync, verify as edVerify } from "node:crypto";
import { Ed25519Program, Keypair, PublicKey } from "@solana/web3.js";
import { nullifierBytes, pda } from "@percsmarket/sdk/pda";
import { app, OPEN_PASS_DOMAIN, openPassNullifier, PASS_RATE_MAX, resetPassRateLimit, takePassToken } from "../src/main";

let rawPubkey: Uint8Array;
beforeAll(() => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  Bun.env.VERIFIER_PRIVATE_KEY = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  rawPubkey = Buffer.from(publicKey.export({ format: "jwk" }).x!, "base64url");
  Bun.env.VERIFIER_PUBLIC_KEY = new PublicKey(rawPubkey).toBase58();
});
beforeEach(() => {
  Bun.env.CREATOR_PASS_MODE = "open";
  resetPassRateLimit();
});

const post = (body: unknown, ip = "203.0.113.7") =>
  app.request("/pass", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": `${ip}, 10.0.0.1` }, body: JSON.stringify(body) });

/** TS port of programs/percsmarket/src/instructions/identity.rs `attestation_message`. */
const rustMessage = (wallet: PublicKey, nullifier: Uint8Array, validUntil: number) =>
  `${wallet.toBase58()}:0x${Buffer.from(nullifier).toString("hex")}:${validUntil}`;

/** TS port of identity.rs `parse_ed25519`: one inline signature, offsets inside this instruction. */
function parseEd25519(data: Uint8Array) {
  if (data.length < 16 || data[0] !== 1) throw new Error("InvalidAttestation");
  const u16 = (i: number) => data[i]! | (data[i + 1]! << 8);
  if (u16(4) !== 0xffff || u16(8) !== 0xffff || u16(14) !== 0xffff) throw new Error("InvalidAttestation");
  return { pk: data.slice(u16(6), u16(6) + 32), msg: data.slice(u16(10), u16(10) + u16(12)) };
}

describe("open creator pass", () => {
  test("signature parity with what register_human checks", async () => {
    const wallet = Keypair.generate().publicKey;
    const res = await post({ wallet: wallet.toBase58() });
    expect(res.status).toBe(200);
    const att = (await res.json()) as { signature: string; message: string; nullifier_hash: string; valid_until: number; verifier_pubkey: string };

    // message == the bytes the program rebuilds from (wallet, nullifier_hash arg, valid_until arg)
    const nullifier = nullifierBytes(att.nullifier_hash);
    expect(nullifier).toHaveLength(32);
    expect(att.message).toBe(rustMessage(wallet, nullifier, att.valid_until));
    expect(att.nullifier_hash).toMatch(/^0x[0-9a-f]{64}$/);

    // the Ed25519Program ix the SDK builds parses the way the program expects, with the configured key
    const ix = Ed25519Program.createInstructionWithPublicKey({
      publicKey: new PublicKey(att.verifier_pubkey).toBytes(),
      message: new TextEncoder().encode(att.message),
      signature: Buffer.from(att.signature, "base64"),
    });
    const parsed = parseEd25519(ix.data);
    expect(Buffer.from(parsed.pk).equals(Buffer.from(rawPubkey))).toBe(true);
    expect(new TextDecoder().decode(parsed.msg)).toBe(att.message);

    // and the signature really verifies under the verifier key
    const pub = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: Buffer.from(rawPubkey).toString("base64url") }, format: "jwk" });
    expect(edVerify(null, Buffer.from(att.message, "utf8"), pub, Buffer.from(att.signature, "base64"))).toBe(true);
    expect(att.valid_until).toBeGreaterThan(Date.now() / 1000);
  });

  test("same wallet → same nullifier (one pass PDA); different wallets differ", async () => {
    const a = Keypair.generate().publicKey.toBase58();
    const b = Keypair.generate().publicKey.toBase58();
    const n1 = ((await (await post({ wallet: a })).json()) as { nullifier_hash: string }).nullifier_hash;
    const n2 = ((await (await post({ wallet: a })).json()) as { nullifier_hash: string }).nullifier_hash;
    expect(n1).toBe(n2);
    expect(n1).toBe(openPassNullifier(a));
    expect(openPassNullifier(b)).not.toBe(n1);
    expect(pda.humanPass(n1).equals(pda.humanPass(n2))).toBe(true);
    // pinned: changing the domain or encoding would hand every wallet a second pass
    expect(OPEN_PASS_DOMAIN).toBe("percsmarket:creator-pass:open:v1:");
    expect(openPassNullifier("11111111111111111111111111111111")).toBe(
      `0x${new Bun.CryptoHasher("sha256").update("percsmarket:creator-pass:open:v1:11111111111111111111111111111111").digest("hex")}`,
    );
  });

  test("rejects bad wallets", async () => {
    expect((await post({ wallet: "nope" })).status).toBe(400);
    expect((await post({})).status).toBe(400);
  });

  test("rate limited per IP", async () => {
    const w = Keypair.generate().publicKey.toBase58();
    for (let i = 0; i < PASS_RATE_MAX; i++) expect((await post({ wallet: w })).status).toBe(200);
    const limited = await post({ wallet: w });
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await post({ wallet: w }, "198.51.100.9")).status).toBe(200);
    // window slides
    const t0 = 1_000_000;
    resetPassRateLimit();
    for (let i = 0; i < PASS_RATE_MAX; i++) takePassToken("x", t0);
    expect(takePassToken("x", t0 + 1).ok).toBe(false);
    expect(takePassToken("x", t0 + 60 * 60_000).ok).toBe(true);
  });

  test("worldid mode: /pass is refused and /config says so; open mode turns World ID routes off", async () => {
    Bun.env.CREATOR_PASS_MODE = "worldid";
    expect((await post({ wallet: Keypair.generate().publicKey.toBase58() })).status).toBe(403);
    expect(((await (await app.request("/config")).json()) as { mode: string }).mode).toBe("worldid");
    Bun.env.CREATOR_PASS_MODE = "open";
    const cfg = (await (await app.request("/config")).json()) as { mode: string; enabled: boolean };
    expect(cfg).toMatchObject({ mode: "open", enabled: true });
    expect((await app.request("/verify", { method: "POST", body: "{}" })).status).toBe(404);
  });
});
