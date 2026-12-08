"use client";

import { useEffect } from "react";
import { useChain } from "@/lib/chain/ChainProvider";
import { explorerTx } from "@/lib/env";

const ERROR_MS = 5000;
const DONE_MS = 6000;
const COPY = { sign: "Approve in your wallet", confirm: "Confirming on Solana…", done: "Confirmed", error: "Failed" } as const;

export function TxToast() {
  const { toast, dismissToast } = useChain();
  const ttl = toast?.phase === "error" ? ERROR_MS : toast?.phase === "done" ? DONE_MS : 0;
  useEffect(() => {
    if (!ttl) return;
    const t = setTimeout(dismissToast, ttl);
    return () => clearTimeout(t);
  }, [toast, ttl, dismissToast]);
  if (!toast) return null;
  const tone = toast.phase === "error" ? "border-no/50" : toast.phase === "done" ? "border-yes/50" : "border-white/20";
  return (
    <div role="status" aria-live="polite" className={`glass glass-strong fixed right-4 bottom-4 z-[60] w-[min(360px,calc(100vw-2rem))] overflow-hidden rounded-2xl border p-4 text-white ${tone}`}>
      <div className="flex items-start gap-3">
        <span className="mt-0.5">
          {toast.phase === "done" ? "✓" : toast.phase === "error" ? "✕" : <span className="inline-block size-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold">{toast.label}</p>
          <p className="mt-0.5 text-[13px] text-white/65">{toast.error ?? COPY[toast.phase]}</p>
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
      {ttl > 0 && (
        <span
          key={toast.id + toast.phase}
          aria-hidden
          className={`toast-timer absolute bottom-0 left-0 h-[3px] w-full origin-left ${toast.phase === "error" ? "bg-no" : "bg-yes"}`}
          style={{ animationDuration: `${ttl}ms` }}
        />
      )}
      <style>{`.toast-timer{animation:toast-timer linear forwards}@keyframes toast-timer{from{transform:scaleX(1)}to{transform:scaleX(0)}}`}</style>
    </div>
  );
}
