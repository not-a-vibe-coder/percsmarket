export interface Ohlc {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

export const MAX_BARS = 300;

/**
 * Indexer candles in probability units, one per bucket up to now. A bucket with no trades
 * repeats the previous close as a flat doji; the current bucket closes at the live price.
 */
export function fillCandles(raw: Ohlc[], step: number, now: number, live: number): Ohlc[] {
  const cur = Math.floor(now / step) * step;
  const byTime = new Map(raw.map((c) => [Math.floor(c.time / step) * step, c]));
  const first = raw.length ? Math.max(Math.floor(raw[0]!.time / step) * step, cur - (MAX_BARS - 1) * step) : cur;
  // seed the carried close from the last candle before the window, if the window cut any off
  let prev = [...raw].reverse().find((c) => c.time < first)?.close ?? raw[0]?.open ?? live;
  const out: Ohlc[] = [];
  for (let t = first; t <= cur; t += step) {
    const c = byTime.get(t);
    const bar = c ? { ...c, time: t } : { time: t, open: prev, high: prev, low: prev, close: prev };
    if (t === cur) {
      bar.close = live;
      bar.high = Math.max(bar.high, live);
      bar.low = Math.min(bar.low, live);
    }
    out.push(bar);
    prev = bar.close;
  }
  return out;
}
