import type { Idl } from "@coral-xyz/anchor";
import { Connection, Keypair } from "@solana/web3.js";
import { Pool } from "pg";
// The IDL carries the program address; it must match the deployed build.
import idl from "@percsmarket/sdk/idl";
import { createKeeper, executeJob, Reschedule, type Job } from "./jobs";

const port = Number(Bun.env.KEEPER_PORT ?? Bun.env.PORT ?? 8789);
const databaseUrl = Bun.env.DATABASE_URL;
const rpcUrl = Bun.env.SOLANA_RPC_URL;
const keypairPath = Bun.env.KEEPER_KEYPAIR;
const pollMs = Number(Bun.env.KEEPER_POLL_MS ?? 15000);
const MAX_ATTEMPTS = 8;

if (!databaseUrl || !rpcUrl || !keypairPath) throw new Error("DATABASE_URL, SOLANA_RPC_URL and KEEPER_KEYPAIR are required");
const pool = new Pool({ connectionString: databaseUrl, max: 4, ssl: Bun.env.PGSSL === "disable" ? false : { rejectUnauthorized: true } });
const connection = new Connection(rpcUrl, "confirmed");
const payer = Keypair.fromSecretKey(Uint8Array.from(await Bun.file(keypairPath).json()));
const keeper = await createKeeper(pool, connection, idl as Idl, payer);
let stopping = false;

async function claimJob(): Promise<Job | null> {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const r = await client.query(`select id,kind,target,attempts from keeper_jobs where status='queued' and due_at<=now() order by due_at for update skip locked limit 1`);
    if (!r.rowCount) {
      await client.query("commit");
      return null;
    }
    const job = r.rows[0] as Job;
    await client.query(`update keeper_jobs set status='running',attempts=attempts+1 where id=$1`, [job.id]);
    await client.query("commit");
    return job;
  } catch (e) {
    await client.query("rollback");
    throw e;
  } finally {
    client.release();
  }
}

/** Put a job back in the queue (unless one for the same target is already queued). */
async function requeue(job: Job, seconds: number, error: string | null, resetAttempts: boolean) {
  await pool.query(
    `update keeper_jobs set status='queued', last_error=$2, due_at=now()+make_interval(secs=>$3), attempts=case when $4 then 0 else attempts end
     where id=$1 and not exists (select 1 from keeper_jobs q where q.kind=$5 and q.target=$6 and q.status='queued')`,
    [job.id, error, seconds, resetAttempts, job.kind, job.target],
  );
  await pool.query(`delete from keeper_jobs where id=$1 and status='running'`, [job.id]);
}

async function run() {
  while (!stopping) {
    const job = await claimJob();
    if (!job) {
      await Bun.sleep(pollMs);
      continue;
    }
    try {
      await executeJob(keeper, job);
      await pool.query(`delete from keeper_jobs where id=$1`, [job.id]);
    } catch (e) {
      if (e instanceof Reschedule) {
        await requeue(job, e.afterSeconds, null, true);
        continue;
      }
      const reason = e instanceof Error ? e.message : String(e);
      console.error({ job: job.id, kind: job.kind, reason });
      if (job.attempts + 1 >= MAX_ATTEMPTS) {
        await pool.query(`update keeper_jobs set status='failed', last_error=$2 where id=$1`, [job.id, reason]);
      } else {
        await requeue(job, Math.min(3600, 15 * 2 ** job.attempts), reason, false);
      }
    }
  }
}

const server = Bun.serve({
  port,
  fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/health") return Response.json({ ok: true, service: "keeper", programId: keeper.program.programId.toBase58(), payer: payer.publicKey.toBase58() });
    return new Response("Not found", { status: 404 });
  },
});
console.info(`keeper listening on ${server.port}; program=${keeper.program.programId.toBase58()}`);
const stop = () => {
  stopping = true;
  server.stop();
  void pool.end();
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
void run();
