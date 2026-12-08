"use client";

import { useMemo, useState } from "react";
import { PRICE_SCALE, toNumber, type Candle } from "@percsmarket/sdk";
import { api } from "@/lib/api";
import { usePoll } from "@/lib/chain/hooks";
import { Tabs } from "@/components/app/ui";

type Tf = "5m" | "1h" | "1d";

/** YES probability over time from the indexer's candles; flat at the live price until trades land. */
export function PriceChart({ market, live }: { market: string; live: bigint }) {
  const [tf, setTf] = useState<Tf>("5m");
  const candles = usePoll(() => api.candles(market, tf), [market, tf], 30_000);
  const W = 640;
  const H = 220;
  const pad = { l: 8, r: 44, t: 12, b: 22 };

  const { line, area, last, ticks } = useMemo(() => {
    const pts: Array<[number, number]> = (candles.data ?? []).map((c: Candle) => [c.time, toNumber(BigInt(c.close))]);
    const nowS = Math.floor(Date.now() / 1000);
    pts.push([nowS, toNumber(live)]);
    if (pts.length === 1) pts.unshift([nowS - 3600, toNumber(live)]);
    const t0 = pts[0]![0];
    const t1 = pts[pts.length - 1]![0] || t0 + 1;
    const x = (t: number) => pad.l + ((t - t0) / Math.max(1, t1 - t0)) * (W - pad.l - pad.r);
    const y = (p: number) => pad.t + (1 - p) * (H - pad.t - pad.b);
    const d = pts.map(([t, p], i) => `${i ? "L" : "M"}${x(t).toFixed(1)},${y(p).toFixed(1)}`).join("");
    return {
      line: d,
      area: `${d}L${x(t1)},${H - pad.b}L${x(t0)},${H - pad.b}Z`,
      last: { x: x(t1), y: y(toNumber(live)) },
      ticks: [0, 0.25, 0.5, 0.75, 1].map((p) => ({ y: y(p), label: `${Math.round(p * 100)}%` })),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candles.data, live]);

  return (
    <div className="glass rounded-[24px] p-4">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[13px] text-white/60">Chance of YES</span>
        <Tabs<Tf> value={tf} onChange={setTf} items={[{ id: "5m", label: "5m" }, { id: "1h", label: "1h" }, { id: "1d", label: "1d" }]} className="w-40" />
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`YES at ${Math.round(toNumber(live) * 100)} percent`}>
        <defs>
          <linearGradient id="pc-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#4ade80" stopOpacity=".28" />
            <stop offset="100%" stopColor="#4ade80" stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((t) => (
          <g key={t.label}>
            <line x1={pad.l} x2={W - pad.r} y1={t.y} y2={t.y} stroke="rgba(255,255,255,.07)" />
            <text x={W - pad.r + 6} y={t.y + 4} fill="rgba(255,255,255,.4)" fontSize="11" fontFamily="var(--font-mono)">
              {t.label}
            </text>
          </g>
        ))}
        <path d={area} fill="url(#pc-fill)" />
        <path d={line} fill="none" stroke="#4ade80" strokeWidth="2" strokeLinejoin="round" />
        <circle cx={last.x} cy={last.y} r="4.5" fill="#4ade80" />
        <circle cx={last.x} cy={last.y} r="9" fill="#4ade80" opacity=".25" className="animate-ping" style={{ transformOrigin: `${last.x}px ${last.y}px` }} />
      </svg>
      {candles.data && candles.data.length === 0 && <p className="text-[12px] text-white/40">No trades yet — the line fills in as people trade.</p>}
    </div>
  );
}

export const priceScale = PRICE_SCALE;
