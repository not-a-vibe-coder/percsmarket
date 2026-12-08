import type { Metadata } from "next";
import { CreateMarket } from "@/components/create/CreateMarket";

export const metadata: Metadata = { title: "Create a market", alternates: { canonical: "/create" } };

export default function CreatePage() {
  return <CreateMarket />;
}
