import type { NextRequest } from "next/server";
import { TTL } from "@/lib/coingecko/client";
import { guard } from "@/lib/coingecko/guard";
import { bad, respond } from "@/lib/coingecko/http";
import { isSolAddress, pool } from "@/lib/coingecko/service";

/** GET /api/cg/pool/:address?token=<mint> → one pool, priced for that token. */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/cg/pool/[address]">) {
  const denied = guard(req);
  if (denied) return denied;
  const { address } = await ctx.params;
  const token = req.nextUrl.searchParams.get("token") ?? "";
  if (!isSolAddress(address) || !isSolAddress(token)) return bad("Pool and token must be Solana addresses.");
  return respond(() => pool(address, token), TTL.price);
}
