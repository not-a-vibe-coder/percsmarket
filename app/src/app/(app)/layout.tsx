import { WalletProviders } from "@/components/providers/WalletProviders";
import { ChainProvider } from "@/lib/chain/ChainProvider";
import { SlipProvider } from "@/lib/slip";
import { AppShell } from "@/components/app/AppShell";

/** Everything behind "Launch app": wallet + chain + parlay slip context, one shell. */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <WalletProviders autoConnect>
      <ChainProvider>
        <SlipProvider>
          <AppShell>{children}</AppShell>
        </SlipProvider>
      </ChainProvider>
    </WalletProviders>
  );
}
