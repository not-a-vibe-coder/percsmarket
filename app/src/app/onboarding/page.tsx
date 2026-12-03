import type { Metadata } from "next";
import { Suspense } from "react";
import { Onboarding } from "@/components/onboarding/Onboarding";
import { WalletProviders } from "@/components/providers/WalletProviders";

export const metadata: Metadata = {
  title: "Get started — Percsmarket",
  description: "Two minutes to your first position: what Percsmarket is, then connect Solflare.",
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
