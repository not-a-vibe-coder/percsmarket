import { beforeAll, describe, expect, test } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { Keypair, PublicKey } from "@solana/web3.js";
import { migrate } from "@percsmarket/indexer/src/migrate";
import { DEFAULT_FAUCET, faucetRoutes, type Dispenser } from "../src/faucet";

const pg = new PGlite({ extensions: { pgcrypto } });
const sent: string[] = [];
let fail = false;
const dispenser: Dispenser = {
  address: Keypair.generate().publicKey,
  usdcMint: Keypair.generate().publicKey,
  async send(wallet: PublicKey) {
    if (fail) throw new Error("rpc down");
    sent.push(wallet.toBase58());
    return { signature: `sig${sent.length}`, sol: sent.length === 1 };
  },
  solBalance: async () => 4.5,
};
const app = faucetRoutes(pg, dispenser, { ...DEFAULT_FAUCET, maxClaimsPerIpPerDay: 3 });
const claim = (wallet: string, ip = "1.1.1.1") =>
  app.request("/api/faucet", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify({ wallet }) });

beforeAll(async () => {
  await migrate(pg, undefined, () => {});
});

describe("faucet", () => {
  test("pays a wallet once per cooldown", async () => {
    const w = Keypair.generate().publicKey.toBase58();
    const r = await claim(w);
    expect(r.status).toBe(200);
    expect((await r.json()).data).toEqual({ signature: "sig1", usdc: "1000000000", sol: "50000000" });
    const again = await claim(w);
    expect(again.status).toBe(429);
    expect((await again.json()).error.code).toBe("COOLDOWN");
    expect(sent).toEqual([w]);
  });

  test("rejects bad and off-curve addresses", async () => {
    expect((await claim("nope")).status).toBe(400);
    const pdaLike = PublicKey.findProgramAddressSync([Buffer.from("x")], Keypair.generate().publicKey)[0];
    expect((await claim(pdaLike.toBase58())).status).toBe(400);
  });

  test("limits claims per IP per day", async () => {
    for (let i = 0; i < 3; i++) expect((await claim(Keypair.generate().publicKey.toBase58(), "9.9.9.9")).status).toBe(200);
    const r = await claim(Keypair.generate().publicKey.toBase58(), "9.9.9.9");
    expect(r.status).toBe(429);
    expect((await r.json()).error.code).toBe("IP_LIMIT");
  });

  test("a failed send releases the claim so the wallet can retry", async () => {
    const w = Keypair.generate().publicKey.toBase58();
    fail = true;
    expect((await claim(w, "2.2.2.2")).status).toBe(503);
    fail = false;
    expect((await claim(w, "2.2.2.2")).status).toBe(200);
  });

  test("status", async () => {
    const { data } = await (await app.request("/api/faucet")).json();
    expect(data.solBalance).toBe(4.5);
    expect(data.usdcPerClaim).toBe("1000000000");
  });
});
