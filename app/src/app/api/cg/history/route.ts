import type { NextRequest } from "next/server";
import { TTL } from "@/lib/coingecko/client";
import { guard } from "@/lib/coingecko/guard";
import { bad, intParam, respond } from "@/lib/coingecko/http";
import { coinCandles, coinHistory, isCoinId, isSolAddress, poolCandles, poolCloseHistory, type OhlcvFrame } from "@/lib/coingecko/service";
import type { ChartTf } from "@/lib/coingecko/types";

const TFS: readonly string[] = ["1h", "4h", "1d"];

/**
 * GET /api/cg/history?coin=<id>&days=<1..365>
 * GET /api/cg/history?pool=<address>&token=<mint>&frame=hour|day&limit=<1..1000>
 * → `[unix seconds, USD]` points, oldest first (volatility model).
 *
 * GET /api/cg/history?coin=<id>&tf=1h|4h|1d
 * GET /api/cg/history?pool=<address>&token=<mint>&tf=1h|4h|1d
 * → `{ candles: [{ time, open, high, low, close }], step, source }` for charts:
 *   coins from /coins/{id}/ohlc, pools from /onchain/…/ohlcv.
 */
export async function GET(req: NextRequest) {
  const denied = guard(req);
  if (denied) return denied;
  const p = req.nextUrl.searchParams;
  const coin = p.get("coin");
  const tf = p.get("tf");
  if (tf !== null) {
    if (!TFS.includes(tf)) return bad("Use tf=1h|4h|1d.");
    if (coin !== null) return isCoinId(coin) ? respond(() => coinCandles(coin, tf as ChartTf), TTL.history) : bad("Use coin=<id>&tf=1h|4h|1d.");
    const pool = p.get("pool") ?? "";
    const mint = p.get("token") ?? "";
    if (!isSolAddress(pool) || !isSolAddress(mint)) return bad("Use pool=<address>&token=<mint>&tf=1h|4h|1d.");
    return respond(() => poolCandles(pool, mint, tf as ChartTf), TTL.history);
  }
  if (coin !== null) {
    const days = intParam(p.get("days"), 1, 365);
    if (!isCoinId(coin) || days === null) return bad("Use coin=<id>&days=1..365.");
    return respond(() => coinHistory(coin, days), TTL.history);
  }
  const poolAddr = p.get("pool") ?? "";
  const token = p.get("token") ?? "";
  const frame = p.get("frame") as OhlcvFrame;
  const limit = intParam(p.get("limit"), 1, 1000);
  if (!isSolAddress(poolAddr) || !isSolAddress(token) || (frame !== "hour" && frame !== "day") || limit === null) return bad("Use pool=<address>&token=<mint>&frame=hour|day&limit=1..1000.");
  return respond(() => poolCloseHistory(poolAddr, token, frame, limit), TTL.history);
}
