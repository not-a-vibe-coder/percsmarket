"use client";

import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { useChain } from "@/lib/chain/ChainProvider";

type State = "idle" | "busy" | "ok" | "error";

/** Network errors (phone switching networks, the API waking up) get one quiet retry. */
async function claimWithRetry(wallet: string) {
  try {
    return await api.claimFaucet(wallet);
  } catch (e) {
    if (e instanceof ApiError) throw e;
    await new Promise((r) => setTimeout(r, 2500));
    return api.claimFaucet(wallet);
  }
}

function explain(e: unknown) {
  if (e instanceof ApiError) {
    if (e.code === "COOLDOWN") return "This wallet already claimed today. Come back tomorrow.";
    if (e.code === "IP_LIMIT") return "Too many claims from this network today. Try Wi-Fi or mobile data instead.";
    return e.message;
  }
  return "Couldn't reach the faucet. Check your connection and try again.";
}

/** One tap: 1,000 test USDC (+ a little SOL for fees) from the devnet faucet. */
export function FaucetButton({ className = "", compact = false, onDone }: { className?: string; compact?: boolean; onDone?: () => void }) {
  const { owner, refresh } = useChain();
  const [state, setState] = useState<State>("idle");
  const [msg, setMsg] = useState("");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  if (!owner) return null;

  const claim = async () => {
    if (state === "busy") return;
    window.clearTimeout(timer.current);
    setState("busy");
    setMsg("");
    try {
      await claimWithRetry(owner.toBase58());
      setState("ok");
      setMsg("1,000 test USDC sent");
      refresh();
      onDone?.();
      timer.current = window.setTimeout(() => setState("idle"), 5000);
    } catch (e) {
      console.warn("faucet", e);
      setState("error");
      setMsg(explain(e));
      timer.current = window.setTimeout(() => setState("idle"), 9000);
    }
  };

  const label = state === "busy" ? "Sending…" : state === "ok" ? "✓ USDC sent" : state === "error" ? "Try again" : compact ? "+ USDC" : "Get test USDC";

  return (
    <span className={`relative inline-flex flex-col ${className}`}>
      <button
        type="button"
        onClick={claim}
        disabled={state === "busy"}
        aria-busy={state === "busy"}
        title="Get 1,000 test USDC"
        className={`inline-flex h-10 cursor-pointer touch-manipulation items-center gap-2 rounded-full border border-white/15 bg-white/8 px-4 text-[13px] font-semibold whitespace-nowrap text-white transition hover:bg-white/14 active:scale-95 disabled:opacity-60 ${state === "ok" ? "border-yes/40 text-yes" : ""} ${className.includes("w-full") ? "w-full justify-center" : ""}`}
      >
        {label}
      </button>
      {msg && state !== "busy" && (
        <span
          role="status"
          className={`${!className.includes("w-full") ? "absolute top-full right-0 mt-2 w-60 rounded-xl border border-white/12 bg-ink/95 p-2.5 shadow-lg" : "mt-2"} text-[12px] leading-snug ${state === "error" ? "text-no" : "text-yes"}`}
        >
          {msg}
        </span>
      )}
    </span>
  );
}
