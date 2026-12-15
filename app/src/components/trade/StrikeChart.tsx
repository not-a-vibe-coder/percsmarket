"use client";

/** CoinGecko candles against the market's strike, with an expiry marker and a "% from strike" readout. */
import { useEffect, useMemo, useRef, useState } from "react";
import { LineStyle, type UTCTimestamp, type WhitespaceData } from "lightweight-charts";
import { cg } from "@/lib/coingecko/browser";
import { usdPrice } from "@/lib/coingecko/format";
import { strikeReadout, type MarketModelRef } from "@/lib/coingecko/marketRef";
import type { CandleHistory, ChartTf } from "@/lib/coingecko/types";
import type { CgInsight } from "@/lib/coingecko/useInsight";
import { CgCredit } from "@/components/app/CgCredit";
import { Skeleton, Tabs } from "@/components/app/ui";
import { OhlcRow, toBars, useCandleChart, useHover, useOnViewChange, type Ohlc } from "./lwChart";

const SPAN: Record<ChartTf, string> = { "1h": "7d", "4h": "30d", "1d": "90d" };

function useCandles(model: MarketModelRef, tf: ChartTf) {
  const s = model.subject;
  const key = `${s.kind === "coin" ? `coin:${s.id}` : `pool:${s.pool}:${s.address}`}:${tf}`;
  const [state, setState] = useState<{ key: string; data?: CandleHistory; error?: string } | null>(null);
  useEffect(() => {
    let live = true;
    const load = () =>
      (s.kind === "coin" ? cg.coinCandles(s.id, tf) : cg.poolCandles(s.pool, s.address, tf))
        .then((data) => live && setState({ key, data }))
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
  const [tf, setTf] = useState<ChartTf>("1h");
  const hist = useCandles(model, tf);
  const live = insight?.priceUsd ?? null;
  const nowMin = Math.floor(now / 60) * 60;
  const el = useRef<HTMLDivElement>(null);
  const api = useCandleChart(el, { type: "custom", formatter: (p: number) => usdPrice(p), minMove: 1e-12 });

  // CoinGecko candles; the live CoinGecko price updates the current bucket when it falls inside it
  const bars = useMemo<Ohlc[]>(() => {
    const c = (hist?.data?.candles ?? []).map((x) => ({ ...x }));
    const last = c[c.length - 1];
    if (last && live !== null && nowMin >= last.time && nowMin < last.time + hist!.data!.step) {
      last.close = live;
      last.high = Math.max(last.high, live);
      last.low = Math.min(last.low, live);
    }
    return c;
  }, [hist, live, nowMin]);

  const step = hist?.data?.step ?? 3_600;
  const lastT = bars[bars.length - 1]?.time ?? 0;
  // show the expiry on the axis when it's no further ahead than the data reaches back; otherwise point to it
  const expiryInView = bars.length > 1 && expiry > lastT && expiry - lastT <= lastT - bars[0]!.time;

  useEffect(() => {
    if (!api) return;
    const pad: WhitespaceData<UTCTimestamp>[] = [];
    if (expiryInView) for (let t = lastT + step; t <= expiry + step; t += step) pad.push({ time: t as UTCTimestamp });
    api.series.setData([...toBars(bars), ...pad]);
    api.series.applyOptions({
      autoscaleInfoProvider: (orig: () => { priceRange: { minValue: number; maxValue: number } } | null) => {
        const r = orig();
        return r ? { ...r, priceRange: { minValue: Math.min(r.priceRange.minValue, model.strike), maxValue: Math.max(r.priceRange.maxValue, model.strike) } } : r;
      },
    });
    const line = api.series.createPriceLine({ price: model.strike, color: "#fbbf24", lineStyle: LineStyle.Dashed, lineWidth: 1, axisLabelVisible: true, title: "strike" });
    return () => api.series.removePriceLine(line);
  }, [api, bars, expiryInView, expiry, lastT, step, model.strike]);

  useEffect(() => {
    api?.chart.timeScale().fitContent();
  }, [api, tf, hist?.data]);

  const [expiryX, setExpiryX] = useState<number | null>(null);
  useOnViewChange(api, el, () => setExpiryX(api && expiryInView ? api.chart.timeScale().timeToCoordinate(expiry as UTCTimestamp) : null));

  const hover = useHover(api, bars);
  const readout = live !== null ? strikeReadout(live, model.strike, model.cmp, insight?.symbol) : null;
  const when = new Date(expiry * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC", timeZoneName: "short" });
  const empty = !!hist && (!!hist.error || bars.length < 2);

  return (
    <div className="glass rounded-[24px] p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[13px] text-white/60">
          {insight?.symbol ?? "Price"} vs strike · {SPAN[tf]} CoinGecko {model.subject.kind === "coin" ? "price" : "pool price"}
        </span>
        <Tabs<ChartTf> value={tf} onChange={setTf} items={[{ id: "1h", label: "1h" }, { id: "4h", label: "4h" }, { id: "1d", label: "1d" }]} className="w-40" />
      </div>
      {readout && <p className={`num mb-1 text-[14px] font-semibold ${readout.outcome === "yes" ? "text-yes" : "text-no"}`}>{readout.text}</p>}
      <div className="h-4">
        <OhlcRow c={hover} fmt={usdPrice} />
      </div>
      <div className="relative h-[240px]">
        <div ref={el} className={`absolute inset-0 ${!hist || empty ? "invisible" : ""}`} role="img" aria-label={`Price candles against a strike of ${usdPrice(model.strike)}`} />
        {expiryX !== null && !empty && hist && (
          <div className="pointer-events-none absolute top-0 bottom-7 border-l border-dashed border-white/35" style={{ left: expiryX }}>
            <span className="num absolute bottom-0 left-1 text-[11px] whitespace-nowrap text-white/50">expiry</span>
          </div>
        )}
        {!hist ? (
          <Skeleton className="absolute inset-0" />
        ) : hist.error ? (
          <p className="absolute inset-0 grid place-items-center text-center text-[13px] text-white/50">CoinGecko price history unavailable: {hist.error}</p>
        ) : empty ? (
          <p className="absolute inset-0 grid place-items-center text-center text-[13px] text-white/50">Not enough CoinGecko price history to chart.</p>
        ) : null}
      </div>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] text-white/40">
          Strike {model.cmp === "gt" ? ">" : model.cmp === "gte" ? "≥" : model.cmp === "lt" ? "<" : "≤"} {usdPrice(model.strike)} · expiry {when}
          {!expiryInView && expiry > now ? " →" : ""}
          {model.origin === "pyth" ? " · resolves from Pyth" : ""}
        </span>
        <CgCredit />
      </div>
    </div>
  );
}
