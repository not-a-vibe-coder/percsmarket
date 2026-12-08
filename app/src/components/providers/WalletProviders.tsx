"use client";

import { useMemo } from "react";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { SolflareWalletAdapter } from "@solana/wallet-adapter-solflare";
import { clusterApiUrl } from "@solana/web3.js";

const cluster = (process.env.NEXT_PUBLIC_SOLANA_CLUSTER as "devnet" | "mainnet-beta" | undefined) ?? "devnet";

/**
 * Solana connection + wallet context. Solflare is registered explicitly so it
 * is offered first even when not installed (it falls back to the web wallet);
 * every other Wallet Standard wallet is discovered automatically.
 */
export function WalletProviders({ children, autoConnect = false }: { children: React.ReactNode; autoConnect?: boolean }) {
  const endpoint = process.env.NEXT_PUBLIC_RPC_URL || clusterApiUrl(cluster);
  const wallets = useMemo(() => [new SolflareWalletAdapter()], []);
  return (
    <ConnectionProvider endpoint={endpoint}>
      <WalletProvider wallets={wallets} autoConnect={autoConnect}>
        {children}
      </WalletProvider>
    </ConnectionProvider>
  );
}
