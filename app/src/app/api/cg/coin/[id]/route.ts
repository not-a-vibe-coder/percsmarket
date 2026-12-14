import type { NextRequest } from "next/server";
import { TTL } from "@/lib/coingecko/client";
import { guard } from "@/lib/coingecko/guard";
import { bad, respond } from "@/lib/coingecko/http";
import { coinDetail, isCoinId } from "@/lib/coingecko/service";

/** GET /api/cg/coin/:id → price, market cap, FDV, 24h volume, Solana mint. */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/cg/coin/[id]">) {
  const denied = guard(req);
  if (denied) return denied;
  const { id } = await ctx.params;
  if (!isCoinId(id)) return bad("Not a CoinGecko coin id.");
  return respond(() => coinDetail(id), TTL.price);
}
