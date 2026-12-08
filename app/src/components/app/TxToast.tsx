"use client";

import { useEffect } from "react";
import { useChain } from "@/lib/chain/ChainProvider";
import { explorerTx } from "@/lib/env";

const COPY = { sign: "Approve in your wallet", confirm: "Confirming on Solana…", done: "Confirmed", error: "Failed" } as const;

export function TxToast() {
  const { toast, dismissToast } = useChain();
  useEffect(() => {
    if (toast?.phase !== "done") return;
    const t = setTimeout(dismissToast, 6000);
    return () => clearTimeout(t);
  }, [toast, dismissToast]);
  if (!toast) return null;
  const tone = toast.phase === "error" ? "border-no/50" : toast.phase === "done" ? "border-yes/50" : "border-white/20";
  return (
    <div role="status" aria-live="polite" className={`glass glass-strong fixed right-4 bottom-4 z-[60] w-[min(360px,calc(100vw-2rem))] rounded-2xl border p-4 text-white ${tone}`}>
      <div className="flex items-start gap-3">
        <span className="mt-0.5">
          {toast.phase === "done" ? "✓" : toast.phase === "error" ? "✕" : <span className="inline-block size-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold">{toast.label}</p>
          <p className="mt-0.5 text-[13px] text-white/65">{toast.phase === "error" ? toast.error : COPY[toast.phase]}</p>
          {toast.signature && (
            <a href={explorerTx(toast.signature)} target="_blank" rel="noreferrer" className="mt-1 inline-block text-[12px] text-cyan underline-offset-2 hover:underline">
              View transaction ↗
            </a>
          )}
        </div>
        {(toast.phase === "done" || toast.phase === "error") && (
          <button onClick={dismissToast} aria-label="Dismiss" className="cursor-pointer text-white/50 hover:text-white">
            ×
          </button>
        )}
      </div>
    </div>
  );
}
