"use client";

/** lightweight-charts themed for the app: transparent on glass, white/40 mono axis text, faint grid, local-time axis. */
import { useEffect, useRef, useState, type RefObject } from "react";
import { CandlestickSeries, ColorType, CrosshairMode, LineStyle, createChart, type CandlestickData, type IChartApi, type ISeriesApi, type PriceFormat, type UTCTimestamp } from "lightweight-charts";

export const UP = "#4ade80";
export const DOWN = "#fb7185";

export interface Ohlc {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

const mono = () => (typeof window === "undefined" ? "monospace" : getComputedStyle(document.documentElement).getPropertyValue("--font-mono").trim() || "monospace");
const pad = (n: number) => String(n).padStart(2, "0");

/** A themed candlestick chart in `el`; disposed on unmount. Returns the chart and series once mounted. */
export function useCandleChart(el: RefObject<HTMLDivElement | null>, priceFormat: PriceFormat) {
  const [api, setApi] = useState<{ chart: IChartApi; series: ISeriesApi<"Candlestick"> } | null>(null);
  const fmt = useRef(priceFormat);
  useEffect(() => {
    if (!el.current) return;
    const chart = createChart(el.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "rgba(255,255,255,.4)", fontFamily: mono(), fontSize: 11, attributionLogo: false },
      grid: { vertLines: { color: "rgba(255,255,255,.04)" }, horzLines: { color: "rgba(255,255,255,.06)" } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.12, bottom: 0.08 } },
      timeScale: {
        borderVisible: false,
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 2,
        tickMarkFormatter: (t: number, kind: number) => {
          const d = new Date(t * 1000);
          // TickMarkType: 0 year, 1 month, 2 day of month, 3 time, 4 time with seconds
          return kind <= 1 ? d.toLocaleDateString("en-US", { month: "short", year: kind === 0 ? "numeric" : undefined }) : kind === 2 ? d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) : `${pad(d.getHours())}:${pad(d.getMinutes())}`;
        },
      },
      localization: { timeFormatter: (t: number) => new Date(t * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: "rgba(255,255,255,.25)", style: LineStyle.Dashed, labelBackgroundColor: "#2a2338" },
        horzLine: { color: "rgba(255,255,255,.25)", style: LineStyle.Dashed, labelBackgroundColor: "#2a2338" },
      },
      handleScale: { axisPressedMouseMove: false },
    });
    const series = chart.addSeries(CandlestickSeries, {
      upColor: UP,
      downColor: DOWN,
      borderUpColor: UP,
      borderDownColor: DOWN,
      wickUpColor: UP,
      wickDownColor: DOWN,
      priceFormat: fmt.current,
      priceLineColor: "rgba(255,255,255,.3)",
    });
    setApi({ chart, series });
    return () => {
      setApi(null);
      chart.remove();
    };
  }, [el]);
  return api;
}

export const toBars = (c: Ohlc[]): CandlestickData<UTCTimestamp>[] => c.map((x) => ({ time: x.time as UTCTimestamp, open: x.open, high: x.high, low: x.low, close: x.close }));

/** The O/H/L/C under the crosshair, or the last candle when the pointer is off the chart. */
export function useHover(api: ReturnType<typeof useCandleChart>, bars: Ohlc[]) {
  const [hover, setHover] = useState<Ohlc | null>(null);
  useEffect(() => {
    if (!api) return;
    const on = (p: { time?: unknown; seriesData: Map<unknown, unknown> }) => {
      const d = p.time !== undefined ? (p.seriesData.get(api.series) as CandlestickData<UTCTimestamp> | undefined) : undefined;
      setHover(d && "open" in d ? { time: d.time as number, open: d.open, high: d.high, low: d.low, close: d.close } : null);
    };
    api.chart.subscribeCrosshairMove(on);
    return () => api.chart.unsubscribeCrosshairMove(on);
  }, [api]);
  return hover ?? bars[bars.length - 1] ?? null;
}

/** Keeps a callback in sync with pan, zoom and resize so overlays (expiry line, live dot) follow the chart. */
export function useOnViewChange(api: ReturnType<typeof useCandleChart>, el: RefObject<HTMLDivElement | null>, cb: () => void) {
  const fn = useRef(cb);
  fn.current = cb;
  useEffect(() => {
    if (!api || !el.current) return;
    const run = () => fn.current();
    api.chart.timeScale().subscribeVisibleLogicalRangeChange(run);
    const ro = new ResizeObserver(() => requestAnimationFrame(run));
    ro.observe(el.current);
    run();
    return () => {
      api.chart.timeScale().unsubscribeVisibleLogicalRangeChange(run);
      ro.disconnect();
    };
  }, [api, el]);
}

/** "O 0.42 H 0.45 L 0.40 C 0.44" row for the hovered candle. */
export function OhlcRow({ c, fmt }: { c: Ohlc | null; fmt: (n: number) => string }) {
  if (!c) return null;
  const tone = c.close >= c.open ? "text-yes" : "text-no";
  return (
    <div className="num pointer-events-none flex flex-wrap gap-x-3 text-[11px] text-white/45">
      <span>{new Date(c.time * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</span>
      {(["open", "high", "low", "close"] as const).map((k) => (
        <span key={k}>
          {k[0]!.toUpperCase()} <span className={tone}>{fmt(c[k])}</span>
        </span>
      ))}
    </div>
  );
}
