"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { UTCTimestamp } from "lightweight-charts";
import { toNumber, type Candle } from "@percsmarket/sdk";
import { api } from "@/lib/api";
import { usePoll } from "@/lib/chain/hooks";
import { Tabs } from "@/components/app/ui";
import { fillCandles, type Ohlc } from "@/lib/candles";
import { DOWN, OhlcRow, UP, toBars, useCandleChart, useHover, useOnViewChange } from "./lwChart";

type Tf = "5m" | "1h" | "1d";
const STEP: Record<Tf, number> = { "5m": 300, "1h": 3_600, "1d": 86_400 };
const pctFmt = (p: number) => `${(p * 100).toFixed(1)}%`;

/** YES probability as candlesticks from the indexer, with a live dot at the current price. */
export function PriceChart({ market, live }: { market: string; live: bigint }) {
  const [tf, setTf] = useState<Tf>("5m");
  const candles = usePoll(() => api.candles(market, tf), [market, tf], 30_000);
  const el = useRef<HTMLDivElement>(null);
  const chart = useCandleChart(el, { type: "custom", formatter: pctFmt, minMove: 0.0001 });
  const liveP = toNumber(live);
  const nowMin = Math.floor(Date.now() / 60_000) * 60;

  const bars = useMemo(() => {
    const raw: Ohlc[] = (candles.data ?? [])
      .map((c: Candle) => ({ time: c.time, open: toNumber(BigInt(c.open)), high: toNumber(BigInt(c.high)), low: toNumber(BigInt(c.low)), close: toNumber(BigInt(c.close)) }))
      .sort((a, b) => a.time - b.time);
    return fillCandles(raw, STEP[tf], nowMin, liveP);
  }, [candles.data, tf, nowMin, liveP]);

  useEffect(() => {
    chart?.series.setData(toBars(bars));
  }, [chart, bars]);
  useEffect(() => {
    chart?.chart.timeScale().fitContent();
  }, [chart, tf, candles.data === undefined]); // eslint-disable-line react-hooks/exhaustive-deps

  const [dot, setDot] = useState<{ x: number; y: number } | null>(null);
  const last = bars[bars.length - 1];
  useOnViewChange(chart, el, () => {
    if (!chart || !last) return setDot(null);
    const x = chart.chart.timeScale().timeToCoordinate(last.time as UTCTimestamp);
    const y = chart.series.priceToCoordinate(liveP);
    setDot(x !== null && y !== null ? { x, y } : null);
  });
  // re-place the dot when the price or data changes, not only on pan/zoom
  useEffect(() => {
    if (!chart || !last) return;
    const x = chart.chart.timeScale().timeToCoordinate(last.time as UTCTimestamp);
    const y = chart.series.priceToCoordinate(liveP);
    setDot(x !== null && y !== null ? { x, y } : null);
  }, [chart, last, liveP]);

  const hover = useHover(chart, bars);
  const color = last && last.close >= last.open ? UP : DOWN;

  return (
    <div className="glass rounded-[24px] p-4">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[13px] text-white/60">Chance of YES</span>
        <Tabs<Tf> value={tf} onChange={setTf} items={[{ id: "5m", label: "5m" }, { id: "1h", label: "1h" }, { id: "1d", label: "1d" }]} className="w-40" />
      </div>
      <div className="h-4">
        <OhlcRow c={hover} fmt={pctFmt} />
      </div>
      <div className="relative h-[240px]">
        <div ref={el} className="absolute inset-0" role="img" aria-label={`YES at ${Math.round(liveP * 100)} percent`} />
        {dot && (
          <span className="pointer-events-none absolute" style={{ left: dot.x, top: dot.y }}>
            <span className="absolute -top-[9px] -left-[9px] size-[18px] animate-ping rounded-full opacity-25" style={{ background: color }} />
            <span className="absolute -top-[4.5px] -left-[4.5px] size-[9px] rounded-full" style={{ background: color }} />
          </span>
        )}
      </div>
      {candles.data && candles.data.length === 0 && <p className="text-[12px] text-white/40">No trades yet — candles fill in as people trade.</p>}
    </div>
  );
}
