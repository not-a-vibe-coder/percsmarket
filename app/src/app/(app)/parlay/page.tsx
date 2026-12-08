import type { Metadata } from "next";
import { ParlayBuilder } from "@/components/parlay/ParlayBuilder";

export const metadata: Metadata = { title: "Parlay", alternates: { canonical: "/parlay" } };

export default function ParlayPage() {
  return <ParlayBuilder />;
}
