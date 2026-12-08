"use client";

import { useState } from "react";
import { api, ApiError } from "@/lib/api";
import { useChain } from "@/lib/chain/ChainProvider";

/** One click: 1,000 test USDC (+ a little SOL for fees) from the devnet faucet. */
export function FaucetButton({ className = "", onDone }: { className?: string; onDone?: () => void }) {
  const { owner, refresh } = useChain();
  const [state, setState] = useState<"idle" | "busy" | "ok" | "error">("idle");
  const [msg, setMsg] = useState("");
  if (!owner) return null;

  const claim = async () => {
    setState("busy");
    try {
      await api.claimFaucet(owner.toBase58());
      setState("ok");
      setMsg("1,000 test USDC sent");
      refresh();
      onDone?.();
    } catch (e) {
      setState("error");
      setMsg(e instanceof ApiError && e.code === "COOLDOWN" ? "Already claimed today. Come back tomorrow." : e instanceof Error ? e.message : "Faucet failed");
    }
    setTimeout(() => setState("idle"), 4000);
  };

  return (
    <button
      onClick={claim}
      disabled={state === "busy"}
      title={state === "idle" ? "Get 1,000 test USDC" : msg}
      className={`inline-flex h-10 cursor-pointer items-center gap-2 rounded-full border border-white/15 bg-white/8 px-4 text-[13px] font-semibold text-white transition hover:bg-white/14 disabled:opacity-60 ${className}`}
    >
      {state === "busy" ? "Sending…" : state === "ok" ? "✓ " + msg : state === "error" ? msg : "Get test USDC"}
    </button>
  );
}
