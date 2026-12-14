import type { Metadata } from "next";
import { CreateMarket } from "@/components/create/CreateMarket";
import { parsePrefill } from "@/lib/coingecko/prefill";

export const metadata: Metadata = { title: "Create a market", alternates: { canonical: "/create" } };

export default async function CreatePage({ searchParams }: PageProps<"/create">) {
  // "Make a market" from the trending strip pre-fills a CoinGecko market
  return <CreateMarket prefill={parsePrefill(await searchParams)} />;
}
