"use client";

import "./buffer";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { AnchorProvider, Program } from "@coral-xyz/anchor";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { ComputeBudgetProgram, PublicKey, Transaction, type Connection, type TransactionInstruction } from "@solana/web3.js";
import { DEFAULT_PARAMS, riskParamsFromChain, type RiskParams } from "@percsmarket/sdk";
import { IDL, PercsmarketClient } from "@percsmarket/sdk/client";
import { ENV } from "@/lib/env";
import { txErrorMessage } from "./errors";

export type TxPhase = "sign" | "confirm" | "done" | "error";
export interface TxToast {
  id: number;
  label: string;
  phase: TxPhase;
  signature?: string;
  error?: string;
}

interface ChainCtx {
  connection: Connection;
  client: PercsmarketClient;
  owner: PublicKey | null;
  risk: RiskParams;
  configLoaded: boolean;
  /** Bumped after every confirmed transaction so reads refresh. */
  version: number;
  refresh: () => void;
  /** Sign, send and confirm one transaction. Resolves to the signature; throws a readable Error. */
  send: (ixs: TransactionInstruction[], label: string) => Promise<string>;
  toast: TxToast | null;
  dismissToast: () => void;
  /** Show a non-transaction message (e.g. faucet results) in the same toast. */
  notify: (label: string, phase: "done" | "error", message?: string) => void;
}

const Ctx = createContext<ChainCtx | null>(null);

// Builders only need the provider to encode instructions; signing goes through the wallet adapter.
const READ_ONLY = {
  publicKey: PublicKey.default,
  signTransaction: async () => {
    throw new Error("read-only provider");
  },
  signAllTransactions: async () => {
    throw new Error("read-only provider");
  },
};

export function ChainProvider({ children }: { children: React.ReactNode }) {
  const { connection } = useConnection();
  const { publicKey, sendTransaction, connected } = useWallet();
  const client = useMemo(() => {
    const provider = new AnchorProvider(connection, READ_ONLY as never, { commitment: "confirmed" });
    return new PercsmarketClient(new Program(IDL, provider), new PublicKey(ENV.usdcMint));
  }, [connection]);

  const [risk, setRisk] = useState<RiskParams>(DEFAULT_PARAMS);
  const [configLoaded, setConfigLoaded] = useState(false);
  const [version, setVersion] = useState(0);
  const [toast, setToast] = useState<TxToast | null>(null);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let live = true;
    client
      .config()
      .then((c) => {
        if (live && c) {
          setRisk(riskParamsFromChain(c.risk));
          setConfigLoaded(true);
        }
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [client]);

  const send = useCallback(
    async (ixs: TransactionInstruction[], label: string) => {
      if (!publicKey || !connected) throw new Error("Connect your wallet first.");
      const id = Date.now();
      setToast({ id, label, phase: "sign" });
      try {
        const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
        const tx = new Transaction({ feePayer: publicKey, blockhash, lastValidBlockHeight }).add(
          ComputeBudgetProgram.setComputeUnitLimit({ units: 1_000_000 }),
          ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 2_000 }),
          ...ixs,
        );
        // simulate first: program errors read much better from simulation logs
        const sim = await connection.simulateTransaction(tx);
        if (sim.value.err) throw Object.assign(new Error(JSON.stringify(sim.value.err)), { logs: sim.value.logs ?? [] });
        const signature = await sendTransaction(tx, connection, { skipPreflight: true });
        setToast({ id, label, phase: "confirm", signature });
        const res = await connection.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, "confirmed");
        if (res.value.err) throw new Error(JSON.stringify(res.value.err));
        setToast({ id, label, phase: "done", signature });
        setVersion((v) => v + 1);
        return signature;
      } catch (e) {
        const message = txErrorMessage(e);
        setToast({ id, label, phase: "error", error: message });
        throw new Error(message);
      }
    },
    [publicKey, connected, connection, sendTransaction],
  );

  const value = useMemo<ChainCtx>(
    () => ({ connection, client, owner: connected ? publicKey : null, risk, configLoaded, version, refresh, send, toast, dismissToast: () => setToast(null), notify: (label, phase, message) => setToast({ id: Date.now(), label, phase, error: message }) }),
    [connection, client, connected, publicKey, risk, configLoaded, version, refresh, send, toast],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useChain() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useChain must be used inside <ChainProvider>");
  return c;
}
