import { Connection, PublicKey } from "@solana/web3.js";
import { Pool } from "pg";

const port=Number(Bun.env.KEEPER_PORT ?? Bun.env.PORT ?? 8789);
const databaseUrl=Bun.env.DATABASE_URL;
const rpcUrl=Bun.env.SOLANA_RPC_URL;
const programId=Bun.env.PERCSMARKET_PROGRAM_ID;
const pollMs=Number(Bun.env.KEEPER_POLL_MS ?? 15000);

if (!databaseUrl || !rpcUrl || !programId) throw new Error("DATABASE_URL, SOLANA_RPC_URL and PERCSMARKET_PROGRAM_ID are required");
const pool=new Pool({connectionString:databaseUrl,max:4,ssl:Bun.env.PGSSL === "disable" ? false : {rejectUnauthorized:true}});
const connection=new Connection(rpcUrl,"confirmed");
const programKey=new PublicKey(programId);
let stopping=false;

type Job={id:number;kind:string;target:string;attempts:number};
async function claimJob():Promise<Job|null>{
  const client=await pool.connect();
  try {
    await client.query("begin");
    const result=await client.query(`select id,kind,target,attempts from keeper_jobs where status='queued' and due_at<=now() order by due_at for update skip locked limit 1`);
    if (!result.rowCount){await client.query("commit");return null;}
    const job=result.rows[0] as Job;
    await client.query(`update keeper_jobs set status='running',attempts=attempts+1 where id=$1`,[job.id]);
    await client.query("commit");
    return job;
  } catch(e){await client.query("rollback");throw e;} finally{client.release();}
}

async function executeJob(job:Job){
  // The generated Anchor IDL and instruction builders are intentionally loaded after the first program build.
  // Keepers only submit public crank instructions; all eligibility and economic checks remain on-chain.
  const idlPath=new URL("../../../target/idl/percsmarket.json",import.meta.url);
  const idl=await Bun.file(idlPath).json().catch(()=>null);
  if (!idl) throw new Error("Anchor IDL missing: build/deploy the program before enabling keeper execution");
  const accountInfo=await connection.getAccountInfo(programKey,"confirmed");
  if (!accountInfo) throw new Error("Configured program id is not deployed on the configured cluster");
  throw new Error(`Instruction adapter for ${job.kind} is pending generated IDL integration (target ${job.target})`);
}

async function run(){
  while(!stopping){
    const job=await claimJob();
    if(!job){await Bun.sleep(pollMs);continue;}
    try { await executeJob(job); await pool.query(`update keeper_jobs set status='done',last_error=null where id=$1`,[job.id]); }
    catch(e){const reason=e instanceof Error?e.message:String(e);console.error({job:job.id,reason});await pool.query(`update keeper_jobs set status='failed',last_error=$2,due_at=now()+least(interval '1 hour',interval '15 seconds' * power(2,least(attempts,8))) where id=$1`,[job.id,reason]);}
  }
}

const server=Bun.serve({port,fetch(req){const url=new URL(req.url);if(url.pathname==="/health")return Response.json({ok:true,service:"keeper",programId});return new Response("Not found",{status:404});}});
console.info(`keeper listening on ${server.port}; program=${programKey.toBase58()}`);
process.on("SIGINT",()=>{stopping=true;server.stop();void pool.end();});
process.on("SIGTERM",()=>{stopping=true;server.stop();void pool.end();});
void run();
