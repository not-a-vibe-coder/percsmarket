/**
 * One web service for Render: indexer API + Helius webhook, World ID verifier,
 * devnet faucet, and the keeper loop, all in one Bun process on $PORT.
 *
 *   /health                 liveness (+ database)
 *   /status                 program, keeper and faucet wallets
 *   /api/*                  indexer read API, questions, faucet
 *   /webhooks/helius        Helius raw-transaction webhook
 *   /verifier/verify        World ID proof → Ed25519 attestation
 */
import { Hono } from "hono";
import { Connection, PublicKey } from "@solana/web3.js";
import { db } from "@percsmarket/indexer/src/db";
import { config as indexerConfig } from "@percsmarket/indexer/src/config";
import { createApp } from "@percsmarket/indexer/src/app";
import { ingestEvent } from "@percsmarket/indexer/src/events";
import { migrate } from "@percsmarket/indexer/src/migrate";
import { app as verifierApp } from "@percsmarket/verifier/src/main";
import { keypairFromEnv, startKeeper, type KeeperHandle } from "@percsmarket/keeper/src/runner";
import { cors } from "hono/cors";
import { originMatcher, parseOrigins } from "@percsmarket/sdk/cors";
import { faucetRoutes, solanaDispenser } from "./faucet";
import { startKeepAlive } from "./keepalive";

const env = (k: string) => Bun.env[k]?.trim() || undefined;
const rpcUrl = env("SOLANA_RPC_URL") ?? "https://api.devnet.solana.com";
const corsOrigins = parseOrigins(env("CORS_ORIGIN"));
const connection = new Connection(rpcUrl, "confirmed");

await migrate(db);

const app = new Hono();
app.use("/api/*", cors({ origin: originMatcher(corsOrigins) }));

// faucet (only when its key and the USDC mint are configured)
const faucetKey = env("FAUCET_KEYPAIR");
const usdcMint = env("USDC_MINT") ?? env("NEXT_PUBLIC_USDC_MINT");
let faucetAddress: string | null = null;
if (faucetKey && usdcMint) {
  const faucet = await keypairFromEnv(faucetKey);
  faucetAddress = faucet.publicKey.toBase58();
  app.route("/", faucetRoutes(db, solanaDispenser(connection, faucet, new PublicKey(usdcMint))));
} else console.warn("faucet disabled: set FAUCET_KEYPAIR and USDC_MINT");

// keeper loop
let keeper: KeeperHandle | null = null;
const keeperKey = env("KEEPER_KEYPAIR");
if (keeperKey && env("KEEPER_ENABLED") !== "false") {
  keeper = await startKeeper({ pool: db, connection, payer: await keypairFromEnv(keeperKey), pollMs: Number(env("KEEPER_POLL_MS") ?? 15_000) });
} else console.warn("keeper disabled: set KEEPER_KEYPAIR");

app.get("/status", async (c) =>
  c.json({
    ok: true,
    programId: indexerConfig.programId,
    rpc: new URL(rpcUrl).host,
    keeper: keeper ? keeper.keeper.payer.publicKey.toBase58() : null,
    faucet: faucetAddress,
    verifier: env("VERIFIER_PUBLIC_KEY") ?? null,
  }),
);

app.route("/verifier", verifierApp);
app.route(
  "/",
  createApp({
    db,
    ingest: (event) => ingestEvent(event, indexerConfig.programId),
    webhookSecret: indexerConfig.webhookSecret,
    keeperQueueToken: env("KEEPER_QUEUE_TOKEN"),
    corsOrigins,
  }),
);

const port = Number(env("PORT") ?? 8787);
const server = Bun.serve({ port, fetch: app.fetch });
const keepAlive = startKeepAlive(env("KEEPALIVE_URL") ?? env("RENDER_EXTERNAL_URL"));
console.info(`percsmarket api on :${server.port} (program ${indexerConfig.programId}, rpc ${new URL(rpcUrl).host})`);

const stop = () => {
  keeper?.stop();
  keepAlive?.stop();
  server.stop();
  void db.end();
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
