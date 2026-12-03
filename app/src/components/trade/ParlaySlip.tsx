"use client";

import { useEffect, useRef, useState } from "react";
import {
  DEFAULT_PARAMS,
  PRICE_SCALE,
  USDC_UNIT,
  cashOutValue,
  combinedOdds,
  potentialPayout,
  sidePrice,
  toNumber,
  type LegInput,
  type ParlayParams,
} from "@percsmarket/sdk";

export interface SlipLeg extends LegInput {
  label: string;
  accent: string;
}

/** Eases a displayed number toward its target (display only). */
function useTweened(target: number, ms = 450) {
  const [v, setV] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (now: number) => {
      const k = Math.min(1, (now - start) / ms);
      const e = 1 - Math.pow(1 - k, 3);
      const x = a + (target - a) * e;
      from.current = x;
      setV(x);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}

const usdc = (x: bigint) => toNumber(x, USDC_UNIT);
const cents = (p: bigint) => `${Math.round(toNumber(p) * 100)}¢`;

/**
 * Parlay slip: stacked glass leg cards, combined odds that animate as legs
 * change, and a live cash-out meter that pulses with every mark update.
 * All values come from @percsmarket/sdk.
 */
export function ParlaySlip({
  legs,
  stake,
  params = DEFAULT_PARAMS,
  className = "",
  style,
}: {
  legs: SlipLeg[];
  stake: bigint;
  params?: ParlayParams;
  className?: string;
  style?: React.CSSProperties;
}) {
  const entries = legs.filter((l) => l.state !== "void").map((l) => l.entry);
  const odds = combinedOdds(entries);
  const payout = potentialPayout(stake, entries, params);
  const cash = cashOutValue(stake, legs, params);

  const oddsShown = useTweened(toNumber(odds));
  const cashShown = useTweened(usdc(cash), 380);
  const fill = Number((cash * 1000n) / (payout || 1n)) / 1000;

  // pulse on every cash-out change
  const [pulse, setPulse] = useState(0);
  const last = useRef(cash);
  useEffect(() => {
    if (cash !== last.current) {
      setPulse((p) => p + 1);
      last.current = cash;
    }
  }, [cash]);

  const up = cash >= stake;

  return (
    <div className={`glass rounded-[28px] p-4 text-white ${className}`} style={style}>
      <div className="flex items-center justify-between px-1 font-mono text-[11px] tracking-[0.14em] text-white/70 uppercase">
        <span>Parlay · {legs.length} legs</span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-1.5 animate-pulse rounded-full bg-[#4ade80]" /> live
        </span>
      </div>

      <ol className="mt-3 grid">
        {legs.map((l, i) => {
          const cur = l.state === "open" ? sidePrice(l.side, l.mark) : l.state === "won" ? PRICE_SCALE : 0n;
          const delta = Number(cur - l.entry) / 10_000;
          return (
            <li
              key={l.market}
              className="glass glass-strong relative flex items-center gap-3 rounded-2xl px-3 py-2.5"
              style={{ marginTop: i ? -6 : 0, zIndex: legs.length - i, transform: `scale(${1 - i * 0.015})` }}
            >
              <span className="size-2.5 shrink-0 rounded-full" style={{ background: l.accent, boxShadow: `0 0 12px ${l.accent}` }} />
              <span className="min-w-0 flex-1 truncate text-[14px] font-medium">{l.label}</span>
              <span className={`num rounded-full px-2 py-0.5 text-[11px] font-bold text-ink ${l.side === "yes" ? "bg-[#4ade80]" : "bg-[#fb7185]"}`}>
                {l.side.toUpperCase()}
              </span>
              <span className="num w-[86px] text-right text-[12px]">
                {cents(l.entry)}
                <span className={delta >= 0 ? "text-[#4ade80]" : "text-[#fb7185]"}>
                  {" "}
                  {delta >= 0 ? "▲" : "▼"}
                  {Math.abs(delta).toFixed(1)}
                </span>
              </span>
            </li>
          );
        })}
      </ol>

      <div className="mt-4 grid grid-cols-3 gap-2 px-1 text-[11px] text-white/60">
        <div>
          Stake
          <div className="num text-[15px] font-bold text-white">${usdc(stake).toFixed(2)}</div>
        </div>
        <div>
          Odds
          <div className="num text-[15px] font-bold text-white">{oddsShown.toFixed(2)}x</div>
        </div>
        <div className="text-right">
          Pays
          <div className="num text-[15px] font-bold text-white">${usdc(payout).toFixed(2)}</div>
        </div>
      </div>

      <div className="mt-4 rounded-2xl bg-black/25 p-3">
        <div className="flex items-baseline justify-between">
          <span className="text-[12px] text-white/70">Cash out now</span>
          <span key={pulse} className={`num slip-pulse text-[24px] font-bold ${up ? "text-[#bbf7d0]" : "text-[#fecdd3]"}`}>
            ${cashShown.toFixed(2)}
          </span>
        </div>
        <div className="relative mt-2 h-2.5 overflow-hidden rounded-full bg-white/10">
          <div
            className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-500 ease-out"
            style={{ width: `${Math.min(100, fill * 100)}%`, background: "linear-gradient(90deg,#8b5cf6,#ec4899,#f59e0b)" }}
          />
          <div className="slip-sheen absolute inset-0" />
        </div>
      </div>

      <style>{`
        .slip-pulse{animation:slip-pulse .6s cubic-bezier(.22,1,.36,1)}
        @keyframes slip-pulse{0%{text-shadow:0 0 0 rgba(255,255,255,0);transform:scale(1)}30%{text-shadow:0 0 18px rgba(255,255,255,.55);transform:scale(1.04)}100%{text-shadow:0 0 0 rgba(255,255,255,0);transform:scale(1)}}
        .slip-sheen{background:linear-gradient(90deg,transparent,rgba(255,255,255,.35),transparent);background-size:40% 100%;background-repeat:no-repeat;animation:slip-sheen 2.4s ease-in-out infinite}
        @keyframes slip-sheen{from{background-position:-40% 0}to{background-position:140% 0}}
      `}</style>
    </div>
  );
}
