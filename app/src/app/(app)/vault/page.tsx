import type { Metadata } from "next";
import { VaultView } from "@/components/vault/VaultView";

export const metadata: Metadata = { title: "Liquidity vault", alternates: { canonical: "/vault" } };

export default function VaultPage() {
  return <VaultView />;
}
