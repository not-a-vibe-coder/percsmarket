import type { NextRequest } from "next/server";
import { TTL } from "@/lib/coingecko/client";
import { guard } from "@/lib/coingecko/guard";
import { bad, respond } from "@/lib/coingecko/http";
import { isSolAddress, tokenDetail } from "@/lib/coingecko/service";

/** GET /api/cg/token/:mint → on-chain price, FDV, market cap, reserves, 24h volume. */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/cg/token/[address]">) {
  const denied = guard(req);
  if (denied) return denied;
  const { address } = await ctx.params;
  if (!isSolAddress(address)) return bad("Not a Solana address.");
  return respond(() => tokenDetail(address), TTL.price);
}
