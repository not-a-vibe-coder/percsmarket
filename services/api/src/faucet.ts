/**
 * Devnet faucet: test USDC (our own mint; the faucet wallet is its mint
 * authority) plus a little SOL for fees when the wallet is nearly empty.
 */
import { Hono } from "hono";
import { createAssociatedTokenAccountIdempotentInstruction, createMintToInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import type { Queryable } from "@percsmarket/indexer/src/app";

export interface FaucetConfig {
  usdcPerClaim: bigint; // base units (6 decimals)
  solPerClaim: bigint; // lamports, sent only when the wallet holds less
  cooldownHours: number;
  maxClaimsPerIpPerDay: number;
}

export const DEFAULT_FAUCET: FaucetConfig = {
  usdcPerClaim: 1_000n * 1_000_000n,
  solPerClaim: BigInt(0.05 * LAMPORTS_PER_SOL),
  cooldownHours: 24,
  // mobile carriers put many phones behind one IP (CGNAT), so keep this generous
  maxClaimsPerIpPerDay: 25,
};

export interface Dispenser {
  address: PublicKey;
  usdcMint: PublicKey;
  /** Send the drip; returns the signature and whether SOL was included. */
  send(wallet: PublicKey, cfg: FaucetConfig): Promise<{ signature: string; sol: boolean }>;
  solBalance(): Promise<number>;
}

/** The real dispenser: one transaction (create ATA if needed, mint USDC, maybe SOL). */
export function solanaDispenser(connection: Connection, faucet: Keypair, usdcMint: PublicKey): Dispenser {
  return {
    address: faucet.publicKey,
    usdcMint,
    async send(wallet, cfg) {
      const ata = getAssociatedTokenAddressSync(usdcMint, wallet, true);
      const tx = new Transaction().add(
        createAssociatedTokenAccountIdempotentInstruction(faucet.publicKey, ata, wallet, usdcMint),
        createMintToInstruction(usdcMint, ata, faucet.publicKey, cfg.usdcPerClaim),
      );
      const needsSol = BigInt(await connection.getBalance(wallet, "confirmed")) < cfg.solPerClaim;
      if (needsSol) tx.add(SystemProgram.transfer({ fromPubkey: faucet.publicKey, toPubkey: wallet, lamports: cfg.solPerClaim }));
      const signature = await sendAndConfirmTransaction(connection, tx, [faucet], { commitment: "confirmed" });
      return { signature, sol: needsSol };
    },
    solBalance: async () => (await connection.getBalance(faucet.publicKey, "confirmed")) / LAMPORTS_PER_SOL,
  };
}

const clientIp = (h: (name: string) => string | undefined) => h("x-forwarded-for")?.split(",")[0]?.trim() || h("x-real-ip") || "unknown";

export function faucetRoutes(db: Queryable, dispenser: Dispenser, cfg: FaucetConfig = DEFAULT_FAUCET) {
  const app = new Hono();

  app.get("/api/faucet", async (c) =>
    c.json({
      data: {
        address: dispenser.address.toBase58(),
        usdcMint: dispenser.usdcMint.toBase58(),
        usdcPerClaim: cfg.usdcPerClaim.toString(),
        solPerClaim: cfg.solPerClaim.toString(),
        cooldownHours: cfg.cooldownHours,
        solBalance: await dispenser.solBalance(),
      },
    }),
  );

  app.post("/api/faucet", async (c) => {
    const body = await c.req.json<{ wallet?: string }>().catch(() => ({}) as { wallet?: string });
    let wallet: PublicKey;
    try {
      wallet = new PublicKey(body.wallet ?? "");
      if (!PublicKey.isOnCurve(wallet.toBytes())) throw new Error("off curve");
    } catch {
      return c.json({ error: { code: "INVALID_WALLET", message: "wallet must be a Solana wallet address" } }, 400);
    }
    const ip = clientIp((n) => c.req.header(n));

    const last = await db.query(
      `select claimed_at from faucet_claims where wallet=$1 and claimed_at > now() - make_interval(hours => $2) order by claimed_at desc limit 1`,
      [wallet.toBase58(), cfg.cooldownHours],
    );
    if (last.rows.length) {
      const retryAt = new Date(new Date(last.rows[0].claimed_at).getTime() + cfg.cooldownHours * 3_600_000).toISOString();
      return c.json({ error: { code: "COOLDOWN", message: `This wallet already claimed; try again after ${retryAt}`, retryAt } }, 429);
    }
    const perIp = await db.query(`select count(*)::int as n from faucet_claims where ip=$1 and claimed_at > now() - interval '1 day'`, [ip]);
    if (Number(perIp.rows[0].n) >= cfg.maxClaimsPerIpPerDay) {
      return c.json({ error: { code: "IP_LIMIT", message: "Too many claims from this network today" } }, 429);
    }

    // reserve the claim first so double-clicks don't both pay out
    const reserved = await db.query(
      `insert into faucet_claims(wallet, ip) select $1, $2
       where not exists (select 1 from faucet_claims where wallet=$1 and claimed_at > now() - make_interval(hours => $3))
       returning id`,
      [wallet.toBase58(), ip, cfg.cooldownHours],
    );
    if (!reserved.rows.length) return c.json({ error: { code: "COOLDOWN", message: "This wallet already claimed" } }, 429);
    const id = reserved.rows[0].id;
    try {
      const { signature, sol } = await dispenser.send(wallet, cfg);
      await db.query(`update faucet_claims set signature=$2 where id=$1`, [id, signature]);
      return c.json({ data: { signature, usdc: cfg.usdcPerClaim.toString(), sol: sol ? cfg.solPerClaim.toString() : "0" } });
    } catch (e) {
      await db.query(`delete from faucet_claims where id=$1`, [id]);
      console.error("faucet send failed", e);
      return c.json({ error: { code: "FAUCET_FAILED", message: "The faucet could not send right now; try again shortly" } }, 503);
    }
  });

  return app;
}
