import type { NextRequest } from "next/server";
import { CgError, TTL } from "@/lib/coingecko/client";
import { guard } from "@/lib/coingecko/guard";
import { bad, intParam, respond } from "@/lib/coingecko/http";
import { coinPriceAt, isCoinId, isSolAddress, poolPriceAt } from "@/lib/coingecko/service";

/**
 * GET /api/cg/price-at?coin=<id>&ts=<unix>
 * GET /api/cg/price-at?pool=<address>&token=<mint>&ts=<unix>
 * → the first CoinGecko price at or after `ts` (resolution evidence), or 404 if none exists yet.
 */
export async function GET(req: NextRequest) {
  const denied = guard(req);
  if (denied) return denied;
  const p = req.nextUrl.searchParams;
  const now = Math.floor(Date.now() / 1000);
  const ts = intParam(p.get("ts"), 1_230_000_000, now);
  if (ts === null) return bad("ts must be a past unix timestamp in seconds.");
  const coin = p.get("coin");
  const poolAddr = p.get("pool");
  const token = p.get("token") ?? "";
  const missing = () => new CgError("NOT_FOUND", "CoinGecko has no price at or after that time yet.", 404);
  if (coin !== null) {
    if (!isCoinId(coin)) return bad("Not a CoinGecko coin id.");
    return respond(async () => (await coinPriceAt(coin, ts, now)) ?? Promise.reject(missing()), now - ts > 86_400 ? TTL.settled : TTL.price);
  }
  if (!poolAddr || !isSolAddress(poolAddr) || !isSolAddress(token)) return bad("Use coin=<id> or pool=<address>&token=<mint>.");
  return respond(async () => (await poolPriceAt(poolAddr, token, ts, now)) ?? Promise.reject(missing()), now - ts > 86_400 ? TTL.settled : TTL.price);
}
