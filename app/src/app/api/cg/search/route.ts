import type { NextRequest } from "next/server";
import { TTL } from "@/lib/coingecko/client";
import { guard } from "@/lib/coingecko/guard";
import { bad, respond } from "@/lib/coingecko/http";
import { search } from "@/lib/coingecko/service";

/** GET /api/cg/search?q= → listed coins + Solana on-chain tokens. */
export async function GET(req: NextRequest) {
  const denied = guard(req);
  if (denied) return denied;
  const q = req.nextUrl.searchParams.get("q")?.trim() ?? "";
  if (q.length < 2 || q.length > 64) return bad("Search needs 2 to 64 characters.");
  return respond(() => search(q), TTL.search);
}
