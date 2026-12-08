/** Standalone keeper (the combined `services/api` also runs this loop). */
import { Connection } from "@solana/web3.js";
import { Pool } from "pg";
import { keypairFromEnv, startKeeper } from "./runner";

const port = Number(Bun.env.KEEPER_PORT ?? Bun.env.PORT ?? 8789);
const databaseUrl = Bun.env.DATABASE_URL;
const rpcUrl = Bun.env.SOLANA_RPC_URL;
const keypair = Bun.env.KEEPER_KEYPAIR;
if (!databaseUrl || !rpcUrl || !keypair) throw new Error("DATABASE_URL, SOLANA_RPC_URL and KEEPER_KEYPAIR (JSON array or file path) are required");

const pool = new Pool({ connectionString: databaseUrl, max: 4, ssl: Bun.env.PGSSL === "disable" ? false : { rejectUnauthorized: true } });
const payer = await keypairFromEnv(keypair);
const handle = await startKeeper({ pool, connection: new Connection(rpcUrl, "confirmed"), payer, pollMs: Number(Bun.env.KEEPER_POLL_MS ?? 15000) });

const server = Bun.serve({
  port,
  fetch(req) {
    if (new URL(req.url).pathname === "/health") return Response.json({ ok: true, service: "keeper", programId: handle.keeper.program.programId.toBase58(), payer: payer.publicKey.toBase58() });
    return new Response("Not found", { status: 404 });
  },
});
console.info(`keeper listening on ${server.port}`);
const stop = () => {
  handle.stop();
  server.stop();
  void pool.end();
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
