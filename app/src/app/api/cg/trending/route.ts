import type { NextRequest } from "next/server";
import { TTL } from "@/lib/coingecko/client";
import { guard } from "@/lib/coingecko/guard";
import { respond } from "@/lib/coingecko/http";
import { trending } from "@/lib/coingecko/service";

/** GET /api/cg/trending → trending coins, trending Solana pools, new Solana pools. */
export async function GET(req: NextRequest) {
  const denied = guard(req);
  if (denied) return denied;
  return respond(() => trending(), TTL.search);
}
