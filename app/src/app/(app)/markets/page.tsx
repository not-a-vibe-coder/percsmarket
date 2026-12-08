import type { Metadata } from "next";
import { MarketsBrowser } from "@/components/app/MarketsBrowser";

export const metadata: Metadata = { title: "Markets", alternates: { canonical: "/markets" } };

export default function MarketsPage() {
  return <MarketsBrowser />;
}
