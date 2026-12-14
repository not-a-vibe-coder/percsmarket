"use client";

/**
 * The order footer every bet goes through, on the coupon-dust checkout's timeline
 * (components/ui/coupon-dust-checkout.tsx):
 *   pick  → the picked ticket's dust flies into the chip beside the total, the
 *           chip rebuilds left to right, then the payout line opens;
 *   total → digits blur and tumble whenever the amount changes;
 *   place → spinner → tick → "placed" view, whose badge throws a ring of dust.
 * Every number comes from the caller, which computes it with @percsmarket/sdk.
 */
import { useEffect, useRef, useState } from "react";
import { clamp01, mulberry32 } from "@/components/ui/coupon-dust-checkout";
import { Ticket } from "@/components/app/Ticket";
import { burstDust, flyDust, STOPS, type TicketKind } from "@/lib/dust";
import { useReducedMotion } from "@/lib/useReducedMotion";
import { explorerTx } from "@/lib/env";

export interface OrderReceipt {
  title?: string;
  lines: string[];
  signature?: string;
}

export interface OrderTicketProps {
  /** "YES" / "NO" / "PARLAY" … */
  code: string;
  /** 0–100, shown on the chip; omit to hide. */
  percent?: number;
  /** Ticket tint; defaults from the code. */
  kind?: TicketKind;
  /** Badge colour on the placed view. */
  tint: string;
  /** Total in dollars (display only). */
  total: number;
  /** Second line under the total, e.g. "Pays $162.30 if YES". */
  note: string;
  noteTone?: "good" | "warn" | "muted";
  label?: string;
  disabled?: boolean;
  disabledReason?: string;
  /** Hide the chip until something is picked. */
  picked?: boolean;
  /** Bump this with `source` set to fly the picked ticket's dust into the chip. */
  pick?: { id: number; source: HTMLElement | null } | null;
  /** Called once the pick's dust has landed (immediately with reduced motion). */
  onLanded?: () => void;
  onPlace: () => Promise<OrderReceipt>;
  onReset?: () => void;
  resetLabel?: string;
}

const money = (n: number) => `$${Math.max(0, n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const BADGE = (() => {
  const pts: string[] = [];
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2 - Math.PI / 2;
    const r = k % 2 ? 10.4 : 12;
    pts.push(`${(12 + r * Math.cos(a)).toFixed(2)} ${(12 + r * Math.sin(a)).toFixed(2)}`);
  }
  return `M${pts.join("L")}Z`;
})();
const DIGIT = /[0-9]/;

/** 0 idle · 1 placing (spinner) · 2 placed (tick) · 3 receipt view. */
type Phase = 0 | 1 | 2 | 3;

export function OrderTicket({
  code,
  percent,
  kind,
  tint,
  total,
  note,
  noteTone = "good",
  label = "Place order",
  disabled,
  disabledReason,
  picked = true,
  pick = null,
  onLanded,
  onPlace,
  onReset,
  resetLabel = "New order",
}: OrderTicketProps) {
  const [order, setOrder] = useState<Phase>(0);
  const [receipt, setReceipt] = useState<OrderReceipt | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [flying, setFlying] = useState(false);
  const amtRef = useRef<HTMLSpanElement>(null);
  const chipRef = useRef<HTMLSpanElement>(null);
  const badgeRef = useRef<SVGSVGElement>(null);
  const shown = useRef("");
  const timers = useRef<number[]>([]);
  const reduced = useReducedMotion();
  const k: TicketKind = kind ?? (code === "YES" ? "yes" : code === "NO" ? "no" : "parlay");
  const totalStr = money(total);

  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  // pick → dust into the chip; the payout line waits for it to land
  const lastPick = useRef(0);
  useEffect(() => {
    if (!pick || pick.id === lastPick.current) return;
    lastPick.current = pick.id;
    const chip = chipRef.current;
    if (!pick.source || !chip || reduced) {
      onLanded?.();
      return;
    }
    setFlying(true);
    flyDust({ from: pick.source, to: chip, stops: STOPS[k], dissolve: pick.source, keepDissolved: true, seed: pick.id % 100_000 }).then(() => {
      setFlying(false);
      onLanded?.();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pick?.id]);

  // the total: digits blur and tumble left to right
  useEffect(() => {
    const el = amtRef.current;
    if (!el) return;
    const from = shown.current;
    shown.current = totalStr;
    if (!from || from === totalStr || reduced) {
      el.textContent = totalStr;
      return;
    }
    const len = Math.max(from.length, totalStr.length);
    el.textContent = "";
    const spans = Array.from({ length: len }, (_, i) => {
      const s = document.createElement("span");
      s.className = "ot-ch";
      s.textContent = from[i] ?? "";
      el.appendChild(s);
      return s;
    });
    const rnd = mulberry32(len * 97 + totalStr.charCodeAt(1));
    const t0 = performance.now();
    const STAG = 0.028, SPIN = 0.12, SETTLE = 0.09;
    let last = -1;
    let raf = 0;
    const tick = (now: number) => {
      const t = (now - t0) / 1000;
      const step = Math.floor(t / 0.05);
      for (let i = 0; i < len; i++) {
        const a = from[i] ?? "", b = totalStr[i] ?? "", s = spans[i]!;
        const lt = t - i * STAG;
        if (a === b || lt < 0) continue;
        if (lt < SPIN) {
          const q = lt / SPIN;
          if (step !== last) s.textContent = DIGIT.test(b || a) ? String(Math.floor(rnd() * 10)) : b || a;
          s.style.filter = `blur(${(1 + 3 * Math.sin(q * Math.PI)).toFixed(2)}px)`;
          s.style.opacity = b ? String(0.55 + 0.25 * Math.cos(q * Math.PI * 2)) : String(1 - q);
        } else {
          const q = clamp01((lt - SPIN) / SETTLE);
          s.textContent = b;
          s.style.filter = q < 1 ? `blur(${(2 * (1 - q)).toFixed(2)}px)` : "";
          s.style.opacity = q < 1 ? String(0.6 + 0.4 * q) : "";
        }
      }
      last = step;
      if (t < (len - 1) * STAG + SPIN + SETTLE) raf = requestAnimationFrame(tick);
      else el.textContent = totalStr;
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      el.textContent = totalStr;
    };
  }, [totalStr, reduced]);

  const later = (sec: number, fn: () => void) => timers.current.push(window.setTimeout(fn, sec * 1000));

  const placeOrder = async () => {
    if (order !== 0 || disabled || flying) return;
    setError(null);
    setOrder(1);
    try {
      const r = await onPlace();
      setReceipt(r);
      setOrder(2);
      later(reduced ? 0 : 0.45, () => setOrder(3));
      if (!reduced) later(0.75, () => badgeRef.current && burstDust(badgeRef.current as unknown as HTMLElement, STOPS[k]));
    } catch (e) {
      setOrder(0);
      setError(e instanceof Error ? e.message : "Order failed");
    }
  };

  const back = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setOrder(0);
    setReceipt(null);
    onReset?.();
  };

  const busy = order === 1 || order === 2;
  const cls = ["ot", picked ? "ot-open" : "", picked && !flying && note ? "ot-saved" : "", order ? `ot-ord${order}` : ""].join(" ");

  return (
    <div className={cls}>
      <div className="ot-main" aria-hidden={order === 3 ? true : undefined}>
        {error && <p className="mb-3 rounded-xl border border-no/40 bg-no/10 px-3 py-2 text-[13px] text-no">{error}</p>}
        {disabled && disabledReason && order === 0 && <p className="mb-3 rounded-xl border border-amber/30 bg-amber/10 px-3 py-2 text-[13px] text-amber">{disabledReason}</p>}
        <div className="ot-foot">
          <div className="ot-sum">
            <span className="ot-tl">Total</span>
            <span className="ot-amtrow">
              <span className="ot-chipslot" aria-hidden="true">
                <Ticket ref={chipRef} kind={k} size="chip" code={code} right={percent !== undefined ? `${Math.round(percent)}%` : undefined} />
              </span>
              <span className="ot-amt num" ref={amtRef}>
                {totalStr}
              </span>
            </span>
            <span className="ot-savewrap">
              <span className={`ot-save num ${noteTone === "warn" ? "is-warn" : noteTone === "muted" ? "is-muted" : ""}`}>{note}</span>
            </span>
          </div>
          <button
            type="button"
            className="ot-place"
            onClick={placeOrder}
            disabled={busy || order === 3 || disabled || flying}
            aria-label={order === 1 ? "Placing order" : order >= 2 ? "Order placed" : undefined}
          >
            <span className="ot-pl">{label}</span>
            <svg className="ot-spin" width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
              <circle cx="11" cy="11" r="8.5" fill="none" stroke="rgba(10,10,11,.15)" strokeWidth="2.4" />
              <path d="M11 2.5a8.5 8.5 0 0 1 8.5 8.5" fill="none" stroke="#0a0a0b" strokeWidth="2.4" strokeLinecap="round" />
            </svg>
            <svg className="ot-tick" width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
              <path d="M5.5 11.5l3.8 3.7 7.2-8" fill="none" stroke="#0a0a0b" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
      </div>

      <div className="ot-done" aria-hidden={order === 3 ? undefined : true}>
        <svg ref={badgeRef} className="ot-dbadge" viewBox="0 0 24 24" aria-hidden="true" style={{ color: tint }}>
          <path d={BADGE} fill="currentColor" />
          <path d="M7.6 12.3l3 2.9 5.8-6" fill="none" stroke="#0a0a0b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <h3 className="ot-dt">{receipt?.title ?? "Order placed"}</h3>
        {receipt?.lines.map((l, i) => (
          <span key={i} className={`ot-dl num ${i === 1 ? "ot-dg" : ""}`}>
            {l}
          </span>
        ))}
        {receipt?.signature && (
          <a className="ot-dl ot-link" href={explorerTx(receipt.signature)} target="_blank" rel="noreferrer">
            View transaction ↗
          </a>
        )}
        <button type="button" className="ot-back" tabIndex={order === 3 ? 0 : -1} onClick={back}>
          {resetLabel}
        </button>
      </div>
      <div className="sr-only" aria-live="polite">
        {order === 3 && receipt ? `${receipt.title ?? "Order placed"}. ${receipt.lines.join(". ")}` : ""}
      </div>

      <style>{`
        .ot{position:relative;border-radius:22px;background:rgba(0,0,0,.3);border:.5px solid rgba(255,255,255,.12);padding:14px 16px;overflow:hidden}
        .ot-main{transition:opacity .26s ease .18s,filter .26s ease .18s,transform .26s ease .18s}
        .ot-ord3 .ot-main{opacity:0;filter:blur(6px);transform:translateY(-8px);pointer-events:none;transition-delay:0s}
        .ot-foot{display:flex;align-items:center;justify-content:space-between;gap:12px}
        .ot-sum{display:grid;grid-template-rows:16px 30px 0fr;min-width:0;transition:grid-template-rows .3s cubic-bezier(.65,0,.35,1)}
        .ot-saved .ot-sum{grid-template-rows:16px 30px 1fr}
        .ot-tl{font-size:11px;line-height:16px;letter-spacing:.14em;text-transform:uppercase;color:rgba(255,255,255,.5)}
        .ot-amtrow{display:flex;align-items:center;height:30px;white-space:nowrap}
        .ot-chipslot{display:block;flex:none;width:0;height:24px;overflow:hidden;transition:width .32s cubic-bezier(.3,.7,.2,1)}
        .ot-open .ot-chipslot{width:72px}
        .ot-amt{font-size:26px;line-height:30px;font-weight:800;letter-spacing:-.01em;color:#fff}
        .ot-ch{display:inline-block;white-space:pre}
        .ot-savewrap{overflow:hidden;min-height:0}
        .ot-save{display:block;font-size:12.5px;line-height:18px;color:#86efac;opacity:0;transition:opacity .25s ease;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .ot-saved .ot-save{opacity:1;transition:opacity .35s ease .05s}
        .ot-save.is-warn{color:#fcd34d}.ot-save.is-muted{color:rgba(255,255,255,.6)}
        .ot-place{appearance:none;position:relative;flex:none;display:grid;grid-template:100%/100%;min-width:140px;height:50px;padding:0 20px;border:0;border-radius:999px;background:#fff;color:#0a0a0b;font:inherit;font-size:15px;font-weight:700;cursor:pointer;overflow:hidden;transition:min-width .34s cubic-bezier(.3,.7,.2,1),padding .34s,background .25s,transform .15s,opacity .2s}
        .ot-place>*{grid-area:1/1;place-self:center;min-width:0}
        .ot-place:hover:not(:disabled){background:#e9e9ee}
        .ot-place:active:not(:disabled){transform:scale(.97)}
        .ot-place:disabled{cursor:not-allowed}
        .ot:not(.ot-ord1):not(.ot-ord2) .ot-place:disabled{opacity:.45}
        .ot-pl{max-width:100%;overflow:hidden;white-space:nowrap;line-height:20px;transition:opacity .12s}
        .ot-spin,.ot-tick{display:block;opacity:0;transition:opacity .2s}
        .ot-spin{animation:ot-rot .8s linear infinite}
        .ot-tick path{stroke-dasharray:20;stroke-dashoffset:20;transition:stroke-dashoffset .32s cubic-bezier(.3,.7,.2,1) .08s}
        .ot-ord1 .ot-place,.ot-ord2 .ot-place,.ot-ord3 .ot-place{min-width:50px;padding:0;transform:none}
        .ot-ord1 .ot-pl,.ot-ord2 .ot-pl,.ot-ord3 .ot-pl{opacity:0}
        .ot-ord1 .ot-spin{opacity:1;transition-delay:.16s}
        .ot-ord2 .ot-place,.ot-ord3 .ot-place{background:#3ccf73}
        .ot-ord2 .ot-tick,.ot-ord3 .ot-tick{opacity:1}
        .ot-ord2 .ot-tick path,.ot-ord3 .ot-tick path{stroke-dashoffset:0}
        @keyframes ot-rot{to{transform:rotate(360deg)}}
        .ot-done{position:absolute;inset:0;z-index:1;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:16px;text-align:center;opacity:0;pointer-events:none;transition:opacity .2s ease}
        .ot-ord3{min-height:248px}
        .ot-ord3 .ot-done{opacity:1;pointer-events:auto;transition:opacity .3s ease .14s}
        .ot-done>*{transform:translateY(8px);opacity:0;transition:transform .2s ease,opacity .2s ease}
        .ot-ord3 .ot-done>*{transform:none;opacity:1;transition:transform .5s cubic-bezier(.2,.8,.2,1),opacity .35s ease}
        .ot-ord3 .ot-done>:nth-child(2){transition-delay:.22s}
        .ot-ord3 .ot-done>:nth-child(3){transition-delay:.28s}
        .ot-ord3 .ot-done>:nth-child(4){transition-delay:.34s}
        .ot-ord3 .ot-done>:nth-child(5){transition-delay:.4s}
        .ot-ord3 .ot-done>:nth-child(6){transition-delay:.46s}
        .ot-dbadge{display:block;flex:none;width:56px;height:56px}
        .ot-done>.ot-dbadge{transform:scale(.5)}
        .ot-ord3 .ot-done>.ot-dbadge{transform:scale(1);transition:transform .55s cubic-bezier(.3,1.6,.5,1) .16s,opacity .2s ease .16s}
        .ot-dt{margin:14px 0 0;font-size:20px;line-height:26px;font-weight:800;letter-spacing:-.01em;color:#fff}
        .ot-dl{display:block;max-width:100%;margin-top:4px;font-size:13px;line-height:19px;color:rgba(255,255,255,.62);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .ot-dg{color:#86efac}
        .ot-link{color:rgba(255,255,255,.5);text-decoration:underline;text-underline-offset:3px}
        .ot-link:hover{color:#fff}
        .ot-back{appearance:none;margin-top:16px;height:40px;padding:0 20px;border:0;border-radius:999px;background:rgba(255,255,255,.1);color:#fff;font:inherit;font-size:14px;font-weight:700;cursor:pointer;transition:background .2s}
        .ot-back:hover{background:rgba(255,255,255,.18)}
        @media (max-width:420px){.ot-place{min-width:116px;padding:0 14px}.ot-amt{font-size:22px}}
        @media (prefers-reduced-motion:reduce){.ot-main,.ot-done,.ot-done>*,.ot-sum,.ot-save,.ot-chipslot,.ot-place{transition:opacity .2s linear!important;transform:none!important;filter:none!important}.ot-spin{animation:none}}
      `}</style>
    </div>
  );
}
