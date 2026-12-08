import type { Metadata } from "next";
import { Suspense } from "react";
import { MarketDetail } from "@/components/trade/MarketDetail";

export const metadata: Metadata = { title: "Market" };

export default async function MarketPage({ params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  return (
    <Suspense>
      <MarketDetail address={address} />
    </Suspense>
  );
}
