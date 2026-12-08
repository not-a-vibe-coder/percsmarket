/** HTTP API. Built from injected deps so tests can run it on PGlite. */
import { Hono } from "hono";
import { cors } from "hono/cors";
import { DEFAULT_CORS_ORIGINS, originMatcher } from "@percsmarket/sdk/cors";
import { canonicalQuestion, parseQuestionUri, questionHash, questionUri, validateQuestion, type IndexedEvent, type QuestionMeta } from "@percsmarket/sdk";
import { decodeHeliusTransaction } from "./anchor-events";

export interface Queryable {
  query(sql: string, params?: unknown[]): Promise<{ rows: any[] }>;
}

export interface AppDeps {
  db: Queryable;
  ingest: (event: IndexedEvent) => Promise<boolean>;
  webhookSecret?: string;
  keeperQueueToken?: string;
  corsOrigins?: string[];
}

const MARKET_COLS = `m.address,m.creator,m.question_uri as "questionUri",q.body as question,m.kind,m.expiry,m.status,m.mark_price::text as "markPrice",m.yes_mint as "yesMint",m.no_mint as "noMint",m.outcome,m.updated_at as "updatedAt"`;
/** Question bodies are joined by the hash inside `percs:q:<hash>`. */
const QUESTION_JOIN = `left join questions q on m.question_uri = 'percs:q:' || q.hash`;

export function createApp(deps: AppDeps) {
  const { db } = deps;
  const app = new Hono();
  app.use("/api/*", cors({ origin: originMatcher(deps.corsOrigins ?? DEFAULT_CORS_ORIGINS) }));
  app.get("/health", async c => { await db.query("select 1"); return c.json({ ok: true, service: "indexer" }); });
  app.get("/api/markets", async c => {
    const limit = Math.min(100, Math.max(1, Number(c.req.query("limit") ?? 30)));
    const cursor = c.req.query("cursor");
    const result = await db.query(`select ${MARKET_COLS} from markets m ${QUESTION_JOIN} where ($1::text is null or m.address < $1) order by m.address desc limit $2`,[cursor ?? null,limit]);
    return c.json({ data: result.rows, nextCursor: result.rows.length === limit ? result.rows.at(-1)?.address : null });
  });
  app.get("/api/markets/:id", async c => {
    const r = await db.query(`select ${MARKET_COLS} from markets m ${QUESTION_JOIN} where m.address=$1`,[c.req.param("id")]);
    return r.rows.length ? c.json({ data:r.rows[0] }) : c.json({ error:{code:"NOT_FOUND",message:"Market not found"} },404);
  });
  app.get("/api/markets/:id/candles", async c => {
    const tf = c.req.query("tf") ?? "1m";
    const interval = ({"1m":"1 minute","5m":"5 minutes","15m":"15 minutes","1h":"1 hour","1d":"1 day"} as Record<string,string>)[tf];
    if (!interval) return c.json({error:{code:"INVALID_TIMEFRAME",message:"tf must be 1m, 5m, 15m, 1h or 1d"}},400);
    const rows = await db.query(`select extract(epoch from date_bin($2::interval,block_time,'epoch'::timestamptz))::bigint as time,(array_agg(mark_price order by block_time asc))[1]::text as open,max(mark_price)::text as high,min(mark_price)::text as low,(array_agg(mark_price order by block_time desc))[1]::text as close,sum(volume)::text as volume,count(*)::text as trades from price_points where market=$1 group by 1 order by 1 desc limit 500`,[c.req.param("id"),interval]);
    return c.json({data:rows.rows.reverse()});
  });
  app.get("/api/accounts/:owner", async c => {
    const owner=c.req.param("owner");
    const [margin, positions, pledges] = await Promise.all([
      db.query(`select address,usdc_balance::text as "usdcBalance",equity::text,initial_margin::text as "initialMargin",maintenance_margin::text as "maintenanceMargin" from margin_accounts where owner=$1`,[owner]),
      db.query(`select address,market,side,shares::text,entry_price::text as "entryPrice",status from positions where owner=$1`,[owner]),
      db.query(`select p.* from pledges p join margin_accounts m on m.address=p.margin_account where m.owner=$1`,[owner]),
    ]);
    return c.json({data:{margin:margin.rows[0] ?? null,positions:positions.rows,pledges:pledges.rows}});
  });
  app.get("/api/parlays/:owner", async c => {
    const r=await db.query(`select p.address,p.stake::text,p.potential_payout::text as "potentialPayout",p.status,p.pledged_to as "pledgedTo",coalesce(jsonb_agg(jsonb_build_object('market',l.market,'side',l.side,'entryPrice',l.entry_price::text,'state',l.state) order by l.leg_index) filter(where l.ticket is not null),'[]') as legs from parlays p left join parlay_legs l on l.ticket=p.address where p.owner=$1 group by p.address order by p.updated_slot desc`,[c.req.param("owner")]);
    return c.json({data:r.rows});
  });
  app.get("/api/vault", async c => {
    const r=await db.query(`select coalesce(sum(amount) filter(where kind='deposit'),0)::text as deposits,coalesce(sum(amount) filter(where kind='withdraw'),0)::text as withdrawals from vault_flows`);
    return c.json({data:r.rows[0]});
  });
  app.get("/api/keeper/queue", async c => {
    if (!deps.keeperQueueToken || c.req.header("authorization") !== `Bearer ${deps.keeperQueueToken}`) return c.json({error:{code:"UNAUTHORIZED",message:"Unauthorized"}},401);
    const r=await db.query(`select id,kind,target,due_at as "dueAt",status,attempts from keeper_jobs where status in ('queued','failed') order by due_at limit 100`);
    return c.json({data:r.rows});
  });

  // Helius raw transaction logs are decoded with target/idl/percsmarket.json.
  app.post("/webhooks/helius", async c => {
    if (!deps.webhookSecret || c.req.header("authorization") !== `Bearer ${deps.webhookSecret}`) return c.json({error:{code:"UNAUTHORIZED",message:"Unauthorized"}},401);
    const body=await c.req.json<any>();
    const input=Array.isArray(body) ? body : body.events;
    if (!Array.isArray(input)) return c.json({error:{code:"INVALID_BODY",message:"Expected Helius transaction array"}},400);
    const events:IndexedEvent[]=[];
    for(const tx of input){
      if(tx?.name && tx?.data && tx?.signature) events.push(tx as IndexedEvent);
      else events.push(...await decodeHeliusTransaction(tx));
    }
    let inserted=0;
    for (const event of events) if (await deps.ingest(event)) inserted++;
    return c.json({accepted:events.length,inserted});
  });
  app.onError((err,c)=>{console.error(err);return c.json({error:{code:"INTERNAL",message:"Internal server error"}},500);});

  // Question bodies (content-addressed; the URI goes into create_market).
  app.post("/api/questions", async c => {
    const body = await c.req.json<unknown>().catch(() => null);
    const errors = validateQuestion(body);
    if (errors.length) return c.json({ error: { code: "INVALID_QUESTION", message: errors.join("; ") } }, 400);
    const q = body as QuestionMeta;
    const hash = await questionHash(q);
    await db.query(`insert into questions(hash, body) values ($1, $2::jsonb) on conflict (hash) do nothing`, [hash, canonicalQuestion(q)]);
    return c.json({ data: { hash, uri: questionUri(hash) } }, 201);
  });
  app.get("/api/questions/:ref", async c => {
    const ref = c.req.param("ref");
    const hash = parseQuestionUri(ref) ?? (/^[0-9a-f]{64}$/.test(ref) ? ref : null);
    if (!hash) return c.json({ error: { code: "INVALID_REF", message: "Expected a 64-hex hash or percs:q: URI" } }, 400);
    const r = await db.query(`select hash, body from questions where hash=$1`, [hash]);
    return r.rows.length ? c.json({ data: { ...r.rows[0], uri: questionUri(hash) } }) : c.json({ error: { code: "NOT_FOUND", message: "Question not found" } }, 404);
  });

  app.onError((err, c) => {
    console.error(err);
    return c.json({ error: { code: "INTERNAL", message: "Internal server error" } }, 500);
  });
  return app;
}
