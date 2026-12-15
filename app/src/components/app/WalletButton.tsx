"use client";

import { useEffect, useRef, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletReadyState, type WalletName } from "@solana/wallet-adapter-base";
import { shortAddr } from "@/lib/format";
import { explorerAddress } from "@/lib/env";

/** Connect (Solflare first) or show the connected address with copy / explorer / disconnect. */
export function WalletButton() {
  const { wallets, wallet, select, connect, connecting, connected, publicKey, disconnect } = useWallet();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState<WalletName | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  useEffect(() => {
    if (!pending || wallet?.adapter.name !== pending || connected || connecting) return;
    connect()
      .then(() => {
        setError(null);
        setOpen(false);
      })
      .catch((e: Error) => setError(e?.message?.includes("User rejected") ? "Connection cancelled." : e?.message || "Could not connect."))
      .finally(() => setPending(null));
  }, [pending, wallet, connected, connecting, connect]);

  const list = wallets
    .filter((w) => w.adapter.name === "Solflare" || w.readyState === WalletReadyState.Installed || w.readyState === WalletReadyState.Loadable)
    .sort((a, b) => (a.adapter.name === "Solflare" ? -1 : b.adapter.name === "Solflare" ? 1 : 0));

  const addr = publicKey?.toBase58();

  return (
    <div ref={ref} className="relative">
      <button
        data-tour="wallet"
        onClick={() => setOpen((o) => !o)}
        className={`pm-fill inline-flex h-10 cursor-pointer items-center gap-2 rounded-full px-4 text-[14px] font-semibold ${connected ? "pm-fill-light glass text-white" : "bg-white text-ink"}`}
      >
        {connected && addr ? (
          <>
            <span className="size-2 rounded-full bg-yes shadow-[0_0_10px_#4ade80]" />
            <span className="num">{shortAddr(addr)}</span>
          </>
        ) : connecting ? (
          "Connecting…"
        ) : (
          "Connect wallet"
        )}
      </button>

      {open && (
        <div className="glass glass-strong absolute right-0 z-50 mt-2 w-64 rounded-2xl p-2 text-white">
          {connected && addr ? (
            <>
              <button
                className="w-full cursor-pointer rounded-xl px-3 py-2 text-left text-[14px] hover:bg-white/10"
                onClick={() => {
                  navigator.clipboard.writeText(addr);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1200);
                }}
              >
                {copied ? "Copied" : "Copy address"}
              </button>
              <a className="block rounded-xl px-3 py-2 text-[14px] hover:bg-white/10" href={explorerAddress(addr)} target="_blank" rel="noreferrer">
                View on Solscan
              </a>
              <button className="w-full cursor-pointer rounded-xl px-3 py-2 text-left text-[14px] text-no hover:bg-white/10" onClick={() => (disconnect(), setOpen(false))}>
                Disconnect
              </button>
            </>
          ) : (
            <>
              {list.map((w) => (
                <button
                  key={w.adapter.name}
                  onClick={() => {
                    setError(null);
                    setPending(w.adapter.name);
                    select(w.adapter.name);
                  }}
                  className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-left text-[14px] hover:bg-white/10"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={w.adapter.icon} alt="" className="size-6 rounded-md" />
                  <span className="flex-1">{w.adapter.name}</span>
                  {w.adapter.name === "Solflare" && <span className="text-[11px] text-white/50">recommended</span>}
                </button>
              ))}
              {error && <p className="px-3 py-1.5 text-[12px] text-no">{error}</p>}
            </>
          )}
        </div>
      )}
    </div>
  );
}
