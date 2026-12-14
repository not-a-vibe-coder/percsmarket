import type { NextRequest } from "next/server";
import { TTL } from "@/lib/coingecko/client";
import { guard } from "@/lib/coingecko/guard";
import { bad, intParam, respond } from "@/lib/coingecko/http";
import { coinHistory, isCoinId, isSolAddress, poolCloseHistory, type OhlcvFrame } from "@/lib/coingecko/service";

/**
 * GET /api/cg/history?coin=<id>&days=<1..365>
 * GET /api/cg/history?pool=<address>&token=<mint>&frame=hour|day&limit=<1..1000>
 * → `[unix seconds, USD]` points, oldest first.
 */
export async function GET(req: NextRequest) {
  const denied = guard(req);
  if (denied) return denied;
  const p = req.nextUrl.searchParams;
  const coin = p.get("coin");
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
