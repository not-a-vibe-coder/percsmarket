import type { Metadata } from "next";
import { Suspense } from "react";
import { Onboarding } from "@/components/onboarding/Onboarding";
import { WalletProviders } from "@/components/providers/WalletProviders";

export const metadata: Metadata = {
  title: "Get started",
  description: "Two minutes to your first position on Percsmarket: how leveraged prediction markets and live parlays work, then connect Solflare.",
  alternates: { canonical: "/onboarding" },
  // openGraph is replaced, not merged, per segment, so restate the shared fields
  openGraph: { type: "website", siteName: "Percsmarket", url: "/onboarding", title: "Get started · Percsmarket", locale: "en_US" },
};

export default function OnboardingPage() {
  return (
    <WalletProviders>
      <Suspense fallback={<div className="min-h-[100svh] bg-ink" />}>
        <Onboarding />
      </Suspense>
    </WalletProviders>
  );
}
