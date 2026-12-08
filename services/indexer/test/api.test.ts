/** API routes on an in-process Postgres (PGlite) with the real migrations applied. */
import { beforeAll, describe, expect, test } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { canonicalQuestion, questionHash, questionUri, type QuestionMeta } from "@percsmarket/sdk";
import { createApp } from "../src/app";
import { migrate } from "../src/migrate";

const pg = new PGlite({ extensions: { pgcrypto } });
const app = createApp({ db: pg, ingest: async () => true, webhookSecret: "hook", keeperQueueToken: "keeper" });
const q: QuestionMeta = { title: "Will SOL close above $300 on Dec 31?", category: "crypto", description: "Pyth SOL/USD at 00:00 UTC." };
const req = (path: string, init?: RequestInit) => app.request(path, init);
const post = (path: string, body: unknown) => req(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

beforeAll(async () => {
  await migrate(pg, undefined, () => {});
});

describe("indexer API", () => {
  test("migrations are applied once", async () => {
    expect(await migrate(pg, undefined, () => {})).toEqual([]);
    const r = await pg.query<{ name: string }>(`select name from schema_migrations order by name`);
    expect(r.rows.map((x) => x.name)).toEqual(["001_initial.sql", "002_keeper_queue.sql", "003_questions.sql", "004_faucet.sql"]);
  });

  test("POST /api/questions stores the body under its hash and is idempotent", async () => {
    const hash = await questionHash(q);
    const a = await post("/api/questions", q);
    expect(a.status).toBe(201);
    expect((await a.json()).data).toEqual({ hash, uri: questionUri(hash) });
    expect((await post("/api/questions", { ...q, title: `  ${q.title}  ` })).status).toBe(201); // same canonical body
    const r = await pg.query(`select count(*)::int as n from questions`);
    expect((r.rows[0] as any).n).toBe(1);
  });

  test("GET /api/questions accepts a hash or URI, and the body re-hashes to it", async () => {
    const hash = await questionHash(q);
    for (const ref of [hash, encodeURIComponent(questionUri(hash))]) {
      const res = await req(`/api/questions/${ref}`);
      expect(res.status).toBe(200);
      const { data } = await res.json();
      expect(await questionHash(data.body)).toBe(hash);
      expect(canonicalQuestion(data.body)).toBe(canonicalQuestion(q));
    }
    expect((await req(`/api/questions/${"0".repeat(64)}`)).status).toBe(404);
    expect((await req(`/api/questions/nope`)).status).toBe(400);
  });

  test("invalid questions are rejected", async () => {
    const res = await post("/api/questions", { title: "", category: "weather" });
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("INVALID_QUESTION");
  });

  test("markets come back with their question body", async () => {
    const hash = await questionHash(q);
    await pg.query(
      `insert into markets(address,creator,question_uri,kind,expiry,status,yes_mint,no_mint,created_slot) values ($1,$2,$3,'creator',$4,'trading',$5,$6,1)`,
      ["Mkt1", "Creator1", questionUri(hash), 1_900_000_000, "Yes1", "No1"],
    );
    const list = (await (await req("/api/markets")).json()).data;
    expect(list[0].question.title).toBe(q.title);
    const one = (await (await req("/api/markets/Mkt1")).json()).data;
    expect(one.question.category).toBe("crypto");
    expect((await req("/api/markets/missing")).status).toBe(404);
  });

  test("webhook and keeper queue need their tokens", async () => {
    expect((await post("/webhooks/helius", [])).status).toBe(401);
    expect((await req("/api/keeper/queue")).status).toBe(401);
    expect((await req("/api/keeper/queue", { headers: { authorization: "Bearer keeper" } })).status).toBe(200);
  });
});
