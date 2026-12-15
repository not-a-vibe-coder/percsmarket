/** Browser-side calls to our own /api/cg routes (the CoinGecko key never leaves the server). */
import type { CgReference } from "@percsmarket/sdk";
import type { CandleHistory, ChartTf, CoinDetail, History, PoolSummary, PriceAt, SearchResult, TokenDetail, Trending } from "./types";

export class CgClientError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/cg${path}`, { signal: signal ?? AbortSignal.timeout(15_000) });
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError" && signal?.aborted) throw e;
    throw new CgClientError("NETWORK", "Couldn't reach the CoinGecko proxy.");
  }
  const body = await res.json().catch(() => null);
  if (!res.ok || !body || !("data" in body)) throw new CgClientError(body?.error?.code ?? "HTTP", body?.error?.message ?? `CoinGecko request failed (${res.status}).`);
  return body.data as T;
}

const q = (o: Record<string, string | number>) => new URLSearchParams(Object.entries(o).map(([k, v]) => [k, String(v)])).toString();

export const cg = {
  search: (query: string, signal?: AbortSignal) => get<SearchResult>(`/search?${q({ q: query })}`, signal),
  coin: (id: string) => get<CoinDetail>(`/coin/${encodeURIComponent(id)}`),
  token: (mint: string) => get<TokenDetail>(`/token/${mint}`),
  pools: (mint: string) => get<PoolSummary[]>(`/token/${mint}/pools`),
  pool: (address: string, token: string) => get<PoolSummary>(`/pool/${address}?${q({ token })}`),
  coinHistory: (id: string, days: number) => get<History>(`/history?${q({ coin: id, days })}`),
  poolHistory: (pool: string, token: string, frame: "hour" | "day", limit: number) => get<History>(`/history?${q({ pool, token, frame, limit })}`),
  coinCandles: (id: string, tf: ChartTf) => get<CandleHistory>(`/history?${q({ coin: id, tf })}`),
  poolCandles: (pool: string, token: string, tf: ChartTf) => get<CandleHistory>(`/history?${q({ pool, token, tf })}`),
  trending: () => get<Trending>(`/trending`),
  priceAt: (ref: CgReference, ts: number) => get<PriceAt>(`/price-at?${q(ref.kind === "coin" ? { coin: ref.id, ts } : { pool: ref.pool, token: ref.address, ts })}`),
};
