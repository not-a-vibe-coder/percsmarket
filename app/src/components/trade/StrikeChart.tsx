"use client";

/** CoinGecko price history against the market's strike, with an expiry marker and a "% to strike" readout. */
import { useEffect, useMemo, useState } from "react";
import { cg } from "@/lib/coingecko/browser";
import { usdPrice } from "@/lib/coingecko/format";
import { strikeReadout, type MarketModelRef } from "@/lib/coingecko/marketRef";
import type { PricePoint } from "@/lib/coingecko/types";
import type { CgInsight } from "@/lib/coingecko/useInsight";
import { CgCredit } from "@/components/app/CgCredit";
import { Skeleton } from "@/components/app/ui";

const DAYS = 7;
const W = 640;
const H = 220;
const PAD = { l: 8, r: 64, t: 14, b: 22 };

function useHistory(model: MarketModelRef) {
  const s = model.subject;
  const key = s.kind === "coin" ? `coin:${s.id}` : `pool:${s.pool}:${s.address}`;
  const [state, setState] = useState<{ key: string; points?: PricePoint[]; error?: string } | null>(null);
  useEffect(() => {
    let live = true;
    const load = () =>
      (s.kind === "coin" ? cg.coinHistory(s.id, DAYS) : cg.poolHistory(s.pool, s.address, "hour", DAYS * 24))
        .then((h) => live && setState({ key, points: h.points }))
        .catch((e: Error) => live && setState({ key, error: e.message }));
    load();
    const t = setInterval(load, 10 * 60_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return state?.key === key ? state : null;
}

export function StrikeChart({ model, insight, expiry, now }: { model: MarketModelRef; insight: CgInsight | null; expiry: number; now: number }) {
  const hist = useHistory(model);
  const live = insight?.priceUsd ?? null;
  const nowMin = Math.floor(now / 60) * 60;

  const g = useMemo(() => {
    const pts = (hist?.points ?? []).slice();
    if (live !== null && pts.length) pts.push([nowMin, live]);
    if (pts.length < 2) return null;
    const t0 = pts[0]![0];
    const tLast = pts[pts.length - 1]![0];
    // show the expiry if it's within as much time ahead as we have behind; otherwise point to it
    const tEnd = Math.max(tLast, Math.min(expiry, tLast + (tLast - t0)));
    const ys = [...pts.map((p) => p[1]), model.strike];
    const lo = Math.min(...ys);
    const hi = Math.max(...ys);
    const pad = (hi - lo || hi * 0.05) * 0.12;
    const [y0, y1] = [Math.max(0, lo - pad), hi + pad];
    const x = (t: number) => PAD.l + ((t - t0) / Math.max(1, tEnd - t0)) * (W - PAD.l - PAD.r);
    const y = (p: number) => PAD.t + (1 - (p - y0) / (y1 - y0)) * (H - PAD.t - PAD.b);
    return {
      line: pts.map(([t, p], i) => `${i ? "L" : "M"}${x(t).toFixed(1)},${y(p).toFixed(1)}`).join(""),
      last: { x: x(tLast), y: y(pts[pts.length - 1]![1]) },
      strikeY: y(model.strike),
      expiryX: expiry <= tEnd ? x(expiry) : null,
      expiryAhead: expiry > tEnd,
    };
  }, [hist?.points, live, nowMin, expiry, model.strike]);

  const readout = live !== null ? strikeReadout(live, model.strike, model.cmp) : null;
  const when = new Date(expiry * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC", timeZoneName: "short" });

  return (
    <div className="glass rounded-[24px] p-4">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-[13px] text-white/60">
          {insight?.symbol ?? "Price"} vs strike · {DAYS}d CoinGecko {model.subject.kind === "coin" ? "price" : "pool price"}
        </span>
        {readout && (
          <span className={`num text-[14px] font-semibold ${readout.outcome === "yes" ? "text-yes" : "text-no"}`}>{readout.text}</span>
        )}
      </div>
      {!hist ? (
        <Skeleton className="h-[200px]" />
      ) : hist.error ? (
        <p className="py-10 text-center text-[13px] text-white/50">CoinGecko price history unavailable: {hist.error}</p>
      ) : !g ? (
        <p className="py-10 text-center text-[13px] text-white/50">Not enough CoinGecko price history to chart.</p>
      ) : (
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`Price against a strike of ${usdPrice(model.strike)}`}>
          <line x1={PAD.l} x2={W - PAD.r} y1={g.strikeY} y2={g.strikeY} stroke="#fbbf24" strokeDasharray="5 5" strokeWidth="1.5" />
          <text x={W - PAD.r + 6} y={g.strikeY + 4} fill="#fbbf24" fontSize="11" fontFamily="var(--font-mono)">
            {usdPrice(model.strike)}
          </text>
          {g.expiryX !== null && (
            <g>
              <line x1={g.expiryX} x2={g.expiryX} y1={PAD.t} y2={H - PAD.b} stroke="rgba(255,255,255,.35)" strokeDasharray="3 4" />
              <text x={g.expiryX - 4} y={H - 6} textAnchor="end" fill="rgba(255,255,255,.5)" fontSize="11" fontFamily="var(--font-mono)">
                expiry
              </text>
            </g>
          )}
          {g.expiryAhead && (
            <text x={W - PAD.r} y={H - 6} textAnchor="end" fill="rgba(255,255,255,.5)" fontSize="11" fontFamily="var(--font-mono)">
              expiry {when} →
            </text>
          )}
          <path d={g.line} fill="none" stroke="#a78bfa" strokeWidth="2" strokeLinejoin="round" />
          <circle cx={g.last.x} cy={g.last.y} r="4.5" fill="#a78bfa" />
          {live !== null && (
            <text x={W - PAD.r + 6} y={g.last.y + 4} fill="#a78bfa" fontSize="11" fontFamily="var(--font-mono)">
              {usdPrice(live)}
            </text>
          )}
        </svg>
      )}
      <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] text-white/40">
          Strike {model.cmp === "gt" ? ">" : model.cmp === "gte" ? "≥" : model.cmp === "lt" ? "<" : "≤"} {usdPrice(model.strike)} · expiry {when}
          {model.origin === "pyth" ? " · resolves from Pyth" : ""}
        </span>
        <CgCredit />
      </div>
    </div>
  );
}
