import { describe, expect, test } from "bun:test";
import { confOk, feedIdHex, planFeedResolution, planSponsored, readPriceUpdate, type Fetcher } from "../src/pyth";

const FEED = "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d"; // SOL/USD
const EXPIRY = 1_900_000_000;
const RISK = { maxPublishLag: 60, maxConfBps: 100 };

/** Fake Hermes: `updates` keyed by publish time; returns the first at/after the requested timestamp. */
function hermes(updates: Array<{ t: number; price: bigint; conf: bigint; expo?: number }>): { fetcher: Fetcher; calls: string[] } {
  const calls: string[] = [];
  const fetcher: Fetcher = async (url) => {
    calls.push(url);
    const ts = Number(url.match(/price\/(\d+)\?/)![1]);
    const u = updates.find((x) => x.t >= ts);
    if (!u) return new Response("not found", { status: 404 });
    return Response.json({
      binary: { encoding: "base64", data: [`UPDATE@${u.t}`] },
      parsed: [{ id: FEED, price: { price: u.price.toString(), conf: u.conf.toString(), expo: u.expo ?? -8, publish_time: u.t } }],
    });
  };
  return { fetcher, calls };
}

const market = { feedId: FEED, expo: -8, expiry: EXPIRY };

describe("feed resolution plan", () => {
  test("waits until expiry", async () => {
    const { fetcher, calls } = hermes([]);
    expect(await planFeedResolution(market, RISK, EXPIRY - 30, fetcher)).toEqual({ action: "wait", seconds: 30, reason: "before expiry" });
    expect(calls).toHaveLength(0);
  });

  test("posts the first update at/after expiry with an acceptable confidence band", async () => {
    const { fetcher, calls } = hermes([{ t: EXPIRY + 1, price: 310_00000000n, conf: 1_000_000n }]);
    const plan = await planFeedResolution(market, RISK, EXPIRY + 5, fetcher);
    expect(plan.action).toBe("post");
    if (plan.action === "post") {
      expect(plan.update.data).toBe(`UPDATE@${EXPIRY + 1}`);
      expect(plan.update.publishTime).toBe(EXPIRY + 1);
    }
    expect(calls[0]).toContain(`/v2/updates/price/${EXPIRY}?ids[]=${FEED}`);
  });

  test("skips updates with a wide confidence band, inside the lag window", async () => {
    const { fetcher } = hermes([
      { t: EXPIRY + 1, price: 310_00000000n, conf: 9_00000000n }, // 2.9%: too wide
      { t: EXPIRY + 4, price: 309_00000000n, conf: 50_000_000n }, // 0.16%: inside the 1% limit
    ]);
    const plan = await planFeedResolution(market, RISK, EXPIRY + 10, fetcher);
    expect(plan.action === "post" && plan.update.publishTime).toBe(EXPIRY + 4);
  });

  test("Hermes not caught up yet: retry shortly", async () => {
    const { fetcher } = hermes([]);
    expect((await planFeedResolution(market, RISK, EXPIRY + 3, fetcher)).action).toBe("wait");
  });

  test("falls back when the only updates are past expiry + lag, or never good enough", async () => {
    expect((await planFeedResolution(market, RISK, EXPIRY + 500, hermes([{ t: EXPIRY + 61, price: 1n, conf: 0n }]).fetcher)).action).toBe("fallback");
    const wide = Array.from({ length: 20 }, (_, i) => ({ t: EXPIRY + i * 3, price: 100n, conf: 50n }));
    expect((await planFeedResolution(market, RISK, EXPIRY + 500, hermes(wide).fetcher)).action).toBe("fallback");
    expect((await planFeedResolution(market, RISK, EXPIRY + 1_000, hermes([]).fetcher)).action).toBe("fallback");
    expect((await planFeedResolution(market, RISK, EXPIRY + 5, hermes([{ t: EXPIRY + 1, price: 1n, conf: 0n, expo: -6 }]).fetcher)).action).toBe("fallback");
  });

  test("helpers", () => {
    expect(confOk({ price: -10_000n, conf: 100n }, 100)).toBe(true);
    expect(confOk({ price: 10_000n, conf: 101n }, 100)).toBe(false);
    expect(feedIdHex([0, 255, 16])).toBe("00ff10");
  });
});

describe("sponsored price account", () => {
  /** PriceUpdateV2 bytes: disc(8) authority(32) Full(1) feed(32) price conf expo publish_time … */
  function account(o: { publishTime: number; price?: bigint; conf?: bigint; expo?: number; partial?: boolean; feed?: string }) {
    const b = Buffer.alloc(8 + 32 + 2 + 32 + 8 + 8 + 4 + 8 + 8 + 8 + 8 + 8);
    let p = 40;
    if (o.partial) (b[p++] = 0), (b[p++] = 5);
    else b[p++] = 1;
    Buffer.from(o.feed ?? FEED, "hex").copy(b, p);
    p += 32;
    b.writeBigInt64LE(o.price ?? 310_00000000n, p);
    b.writeBigUInt64LE(o.conf ?? 1_000_000n, p + 8);
    b.writeInt32LE(o.expo ?? -8, p + 16);
    b.writeBigInt64LE(BigInt(o.publishTime), p + 20);
    return b;
  }
  const read = (o: Parameters<typeof account>[0]) => readPriceUpdate(account(o));

  test("decodes the account the way the program does", () => {
    expect(read({ publishTime: EXPIRY + 3 })).toEqual({ verified: true, feedId: FEED, price: 310_00000000n, conf: 1_000_000n, expo: -8, publishTime: EXPIRY + 3 });
    expect(read({ publishTime: 1, partial: true })!.verified).toBe(false);
  });

  test("polls until the first refresh at/after expiry, then resolves", () => {
    expect(planSponsored(market, RISK, EXPIRY + 2, read({ publishTime: EXPIRY - 4 }))).toEqual({ action: "poll", seconds: 2 });
    expect(planSponsored(market, RISK, EXPIRY + 9, read({ publishTime: EXPIRY + 7 }))).toEqual({ action: "resolve" });
  });

  test("skips to Hermes/backstop when it can't be used", () => {
    expect(planSponsored(market, RISK, EXPIRY + 5, null).action).toBe("skip");
    expect(planSponsored(market, RISK, EXPIRY + 5, read({ publishTime: EXPIRY + 1, partial: true })).action).toBe("skip");
    expect(planSponsored(market, RISK, EXPIRY + 5, read({ publishTime: EXPIRY + 1, feed: "11".repeat(32) })).action).toBe("skip");
    expect(planSponsored(market, RISK, EXPIRY + 90, read({ publishTime: EXPIRY + 75 })).action).toBe("skip"); // past expiry + lag
    expect(planSponsored(market, RISK, EXPIRY + 90, read({ publishTime: EXPIRY - 10 })).action).toBe("skip"); // stalled
    expect(planSponsored(market, RISK, EXPIRY + 58, read({ publishTime: EXPIRY + 57, conf: 9_00000000n })).action).toBe("skip"); // wide, no time left
    expect(planSponsored(market, RISK, EXPIRY + 5, read({ publishTime: EXPIRY + 3, conf: 9_00000000n })).action).toBe("poll"); // wide, wait for next
  });
});
