import type { NextRequest } from "next/server";
import { TTL } from "@/lib/coingecko/client";
import { bad, respond } from "@/lib/coingecko/http";
import { isSolAddress, tokenPools } from "@/lib/coingecko/service";

/** GET /api/cg/token/:mint/pools → top Solana pools (liquidity, 24h volume, age). */
export async function GET(_req: NextRequest, ctx: RouteContext<"/api/cg/token/[address]/pools">) {
  const { address } = await ctx.params;
  if (!isSolAddress(address)) return bad("Not a Solana address.");
  return respond(() => tokenPools(address), TTL.price);
}
