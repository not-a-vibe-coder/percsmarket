/** The keeper job loop, startable on its own (main.ts) or inside the combined API service. */
import type { Idl } from "@coral-xyz/anchor";
import { Connection, Keypair } from "@solana/web3.js";
import type { Pool } from "pg";
import idl from "@percsmarket/sdk/idl";
import { createKeeper, executeJob, Reschedule, type Job, type Keeper } from "./jobs";

const MAX_ATTEMPTS = 8;

/** A keypair from an env value: a JSON byte array, or a path to a JSON keypair file. */
export async function keypairFromEnv(value: string): Promise<Keypair> {
  const v = value.trim();
  const bytes = v.startsWith("[") ? JSON.parse(v) : await Bun.file(v).json();
  return Keypair.fromSecretKey(Uint8Array.from(bytes));
}

export interface KeeperHandle {
  keeper: Keeper;
  stop: () => void;
}

export async function startKeeper(opts: { pool: Pool; connection: Connection; payer: Keypair; pollMs?: number }): Promise<KeeperHandle> {
  const { pool, connection, payer } = opts;
  const pollMs = opts.pollMs ?? 15_000;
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
      let job: Job | null = null;
      try {
        job = await claimJob();
      } catch (e) {
        console.error("keeper: claim failed", e);
        await Bun.sleep(pollMs);
        continue;
      }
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

  void run();
  console.info(`keeper running; program=${keeper.program.programId.toBase58()} payer=${payer.publicKey.toBase58()}`);
  return { keeper, stop: () => (stopping = true) };
}
