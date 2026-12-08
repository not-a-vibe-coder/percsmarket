"use client";

/**
 * The order footer every trade goes through: Total (animated), the side chip
 * (YES/NO + odds), a payout line, and "Place order" → spinner → tick → receipt.
 * On success the chip dissolves into dust on a canvas overlay.
 * Adapted from the coupon-dust checkout (cdc-*) pattern; numbers come from
 * the caller, which computes them with @percsmarket/sdk.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useReducedMotion } from "@/lib/useReducedMotion";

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
  tint: string;
  /** Total in dollars (display only). */
  total: number;
  /** Second line under the total, e.g. "Pays $162.30 if YES". */
  note: string;
  noteTone?: "good" | "warn" | "muted";
  label?: string;
  disabled?: boolean;
  disabledReason?: string;
  onPlace: () => Promise<OrderReceipt>;
  onReset?: () => void;
  resetLabel?: string;
}

const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const BADGE =
  "M12 1.8l2.6 1.9 3.2-.2 1 3.1 2.6 1.9-1 3.1 1 3.1-2.6 1.9-1 3.1-3.2-.2L12 22.2l-2.6-1.9-3.2.2-1-3.1L2.6 15.5l1-3.1-1-3.1 2.6-1.9 1-3.1 3.2.2z";

/** Order phases: 0 idle · 1 placing · 2 placed (tick) · 3 receipt. */
type Phase = 0 | 1 | 2 | 3;

export function OrderTicket({ code, percent, tint, total, note, noteTone = "good", label = "Place order", disabled, disabledReason, onPlace, onReset, resetLabel = "New order" }: OrderTicketProps) {
  const [order, setOrder] = useState<Phase>(0);
  const [receipt, setReceipt] = useState<OrderReceipt | null>(null);
  const [error, setError] = useState<string | null>(null);
  const amtRef = useRef<HTMLSpanElement>(null);
  const chipRef = useRef<HTMLSpanElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const shown = useRef(total);
  const reduced = useReducedMotion();

  // tween the total
  useEffect(() => {
    const el = amtRef.current;
    if (!el) return;
    const from = shown.current;
    if (reduced || from === total) {
      shown.current = total;
      el.textContent = money(total);
      return;
    }
    const start = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / 420);
      const e = 1 - Math.pow(1 - k, 3);
      shown.current = from + (total - from) * e;
      el.textContent = money(shown.current);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [total, reduced]);

  /** Chip → dust: sample the chip's box and blow particles up and to the right. */
  const dust = useCallback(() => {
    const canvas = canvasRef.current;
    const chip = chipRef.current;
    const root = rootRef.current;
    if (!canvas || !chip || !root || reduced) return;
    const r = root.getBoundingClientRect();
    const c = chip.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = r.width * dpr;
    canvas.height = r.height * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    const colors = [tint, "#ffffff", tint, "#f5d0fe"];
    const ps = Array.from({ length: 140 }, () => {
      const x = c.left - r.left + Math.random() * c.width;
      const y = c.top - r.top + Math.random() * c.height;
      const a = -Math.PI / 3 + (Math.random() - 0.5) * 1.6;
      const v = 0.6 + Math.random() * 2.4;
      return { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - Math.random(), life: 0, max: 40 + Math.random() * 50, s: 0.8 + Math.random() * 2, c: colors[(Math.random() * colors.length) | 0]! };
    });
    let raf = 0;
    const step = () => {
      ctx.clearRect(0, 0, r.width, r.height);
      let alive = 0;
      for (const p of ps) {
        if (p.life >= p.max) continue;
        alive++;
        p.life++;
        p.vx *= 0.985;
        p.vy = p.vy * 0.985 - 0.015;
        p.x += p.vx;
        p.y += p.vy;
        ctx.globalAlpha = 1 - p.life / p.max;
        ctx.fillStyle = p.c;
        ctx.fillRect(p.x, p.y, p.s, p.s);
      }
      if (alive) raf = requestAnimationFrame(step);
      else ctx.clearRect(0, 0, r.width, r.height);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [tint, reduced]);

  const placeOrder = async () => {
    if (order !== 0 || disabled) return;
    setError(null);
    setOrder(1);
    try {
      const r = await onPlace();
      setReceipt(r);
      setOrder(2);
      dust();
      setTimeout(() => setOrder(3), reduced ? 0 : 900);
    } catch (e) {
      setOrder(0);
      setError(e instanceof Error ? e.message : "Order failed");
    }
  };

  const back = () => {
    setOrder(0);
    setReceipt(null);
    onReset?.();
  };

  const busy = order === 1 || order === 2;

  return (
    <div ref={rootRef} className={`cdc relative ${order >= 2 ? "is-placed" : ""} ${order === 3 ? "is-done" : ""} ${order === 1 ? "is-busy" : ""}`}>
      <div className="cdc-main">
        {error && <p className="mb-3 rounded-xl border border-no/40 bg-no/10 px-3 py-2 text-[13px] text-no">{error}</p>}
        {disabled && disabledReason && order === 0 && <p className="mb-3 rounded-xl border border-amber/30 bg-amber/10 px-3 py-2 text-[13px] text-amber">{disabledReason}</p>}
        <div className="cdc-foot">
          <div className="cdc-sum">
            <span className="cdc-tl">Total</span>
            <span className="cdc-amtrow">
              <span className="cdc-chipslot" aria-hidden="true">
                <span className="cdc-chip" ref={chipRef} style={{ background: `linear-gradient(135deg, ${tint}, color-mix(in srgb, ${tint} 55%, #000))` }}>
                  <span className="cdc-cline">
                    <span className="cdc-cc">{code}</span>
                    {percent !== undefined && <span className="cdc-cp">{Math.round(percent)}%</span>}
                  </span>
                </span>
              </span>
              <span className="cdc-amt num" ref={amtRef}>
                {money(total)}
              </span>
            </span>
            <span className="cdc-savewrap">
              <span className={`cdc-save num ${noteTone === "warn" ? "is-warn" : noteTone === "muted" ? "is-muted" : ""}`}>{note}</span>
            </span>
          </div>
          <button type="button" className="cdc-place" onClick={placeOrder} disabled={busy || order === 3 || disabled} aria-label={order === 1 ? "Placing order" : order >= 2 ? "Order placed" : undefined}>
            <span className="cdc-pl">{label}</span>
            <svg className="cdc-spin" width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
              <circle cx="11" cy="11" r="8.5" fill="none" stroke="rgba(10,10,11,.15)" strokeWidth="2.4" />
              <path d="M11 2.5a8.5 8.5 0 0 1 8.5 8.5" fill="none" stroke="#0a0a0b" strokeWidth="2.4" strokeLinecap="round" />
            </svg>
            <svg className="cdc-tick" width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
              <path d="M5.5 11.5l3.8 3.7 7.2-8" fill="none" stroke="#0a0a0b" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
      </div>

      <div className="cdc-done" aria-hidden={order === 3 ? undefined : true}>
        <svg className="cdc-dbadge" viewBox="0 0 24 24" aria-hidden="true" style={{ color: tint }}>
          <path d={BADGE} fill="currentColor" />
          <path d="M7.6 12.3l3 2.9 5.8-6" fill="none" stroke="#0a0a0b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <h3 className="cdc-dt">{receipt?.title ?? "Order placed"}</h3>
        {receipt?.lines.map((l, i) => (
          <span key={i} className={`cdc-dl num ${i === 1 ? "cdc-dg" : ""}`}>
            {l}
          </span>
        ))}
        <button type="button" className="cdc-back" tabIndex={order === 3 ? 0 : -1} onClick={back}>
          {resetLabel}
        </button>
      </div>
      <canvas className="cdc-canvas" ref={canvasRef} aria-hidden="true" />
      <div className="sr-only" aria-live="polite">
        {order === 3 && receipt ? `${receipt.title ?? "Order placed"}. ${receipt.lines.join(". ")}` : ""}
      </div>

      <style>{`
        .cdc{border-radius:22px;background:rgba(0,0,0,.28);border:.5px solid rgba(255,255,255,.12);padding:14px;overflow:hidden}
        .cdc-main{transition:opacity .35s var(--ease-out-soft),transform .45s var(--ease-out-soft)}
        .cdc.is-done .cdc-main{opacity:0;transform:translateY(-10px);pointer-events:none}
        .cdc-foot{display:flex;align-items:center;gap:14px}
        .cdc-sum{display:flex;flex-direction:column;min-width:0;flex:1}
        .cdc-tl{font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:rgba(255,255,255,.5)}
        .cdc-amtrow{display:flex;align-items:center;gap:10px;margin-top:2px}
        .cdc-chipslot{display:inline-flex;transition:width .5s var(--ease-glide),opacity .4s}
        .cdc-chip{display:inline-flex;align-items:center;border-radius:999px;padding:4px 10px;box-shadow:inset 0 1px 0 rgba(255,255,255,.35),0 6px 18px -8px rgba(0,0,0,.6);color:#0a0a0b;transition:transform .5s var(--ease-glide),opacity .35s,filter .35s}
        .cdc.is-placed .cdc-chip{opacity:0;transform:translateY(-6px) scale(.85);filter:blur(2px)}
        .cdc-cline{display:inline-flex;gap:6px;align-items:baseline;font-family:var(--font-mono);font-weight:800;font-size:12px}
        .cdc-cp{opacity:.75;font-weight:700}
        .cdc-amt{font-size:26px;font-weight:800;color:#fff;white-space:nowrap}
        .cdc-savewrap{overflow:hidden}
        .cdc-save{display:inline-block;font-size:12.5px;color:#86efac;margin-top:2px}
        .cdc-save.is-warn{color:#fcd34d}.cdc-save.is-muted{color:rgba(255,255,255,.55)}
        .cdc-place{position:relative;display:grid;place-items:center;height:52px;min-width:148px;padding:0 22px;border-radius:999px;background:#fff;color:#0a0a0b;font-weight:800;font-size:15px;cursor:pointer;transition:transform .2s,min-width .45s var(--ease-glide),background .3s}
        .cdc-place:hover:not(:disabled){transform:translateY(-1px)}
        .cdc-place:disabled{cursor:not-allowed}
        .cdc-place:disabled:not(.cdc.is-busy .cdc-place):not(.cdc.is-placed .cdc-place){opacity:.45}
        .cdc-pl,.cdc-spin,.cdc-tick{grid-area:1/1;transition:opacity .25s,transform .35s var(--ease-glide)}
        .cdc-spin,.cdc-tick{opacity:0;transform:scale(.6)}
        .cdc.is-busy .cdc-pl,.cdc.is-placed .cdc-pl{opacity:0;transform:scale(.8)}
        .cdc.is-busy .cdc-place,.cdc.is-placed .cdc-place{min-width:52px;padding:0}
        .cdc.is-busy .cdc-spin{opacity:1;transform:scale(1);animation:cdc-rot .8s linear infinite}
        .cdc.is-placed .cdc-tick{opacity:1;transform:scale(1)}
        .cdc.is-placed .cdc-place{background:#bbf7d0}
        @keyframes cdc-rot{to{rotate:360deg}}
        .cdc-done{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;padding:16px;text-align:center;opacity:0;transform:translateY(12px);pointer-events:none;transition:opacity .4s .05s,transform .5s var(--ease-glide)}
        .cdc.is-done{min-height:210px}
        .cdc.is-done .cdc-done{opacity:1;transform:none;pointer-events:auto}
        .cdc-dbadge{width:38px;height:38px;margin-bottom:4px}
        .cdc-dt{font-size:18px;font-weight:800;color:#fff}
        .cdc-dl{font-size:13px;color:rgba(255,255,255,.65)}
        .cdc-dg{color:#86efac}
        .cdc-back{margin-top:10px;border-radius:999px;padding:7px 16px;font-size:13px;font-weight:700;background:rgba(255,255,255,.1);color:#fff;cursor:pointer}
        .cdc-back:hover{background:rgba(255,255,255,.18)}
        .cdc-canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
        @media (max-width:420px){.cdc-place{min-width:120px}.cdc-amt{font-size:22px}}
      `}</style>
    </div>
  );
}
