"use client";

/**
 * Live CoinGecko data for one market subject: spot price, liquidity/volume/
 * valuation, and realized volatility over a window that fits the horizon.
 * Every value is what CoinGecko returned, or null; nothing is filled in.
 */
import { useEffect, useMemo, useState } from "react";
import { SECONDS_PER_YEAR, correlationGroup, historyWindow, probability, realizedVol, type Cmp, type VolEstimate } from "@percsmarket/sdk/model";
import { cg } from "./browser";

export type CgSubject = { kind: "coin"; id: string } | { kind: "onchain_token"; address: string; pool: string };

export interface CgInsight {
  subject: CgSubject;
  name: string;
  symbol: string;
  image: string | null;
  /** CoinGecko coin id (for on-chain tokens, when CoinGecko lists the token as a coin). */
  coinId: string | null;
  /** CoinGecko category ids of that coin; null when there is no coin. */
  categoryIds: string[] | null;
  priceUsd: number | null;
  /** Unix seconds when this price was fetched. */
  fetchedAt: number;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  marketCapUsd: number | null;
  fdvUsd: number | null;
  poolName: string | null;
  poolCreatedAt: number | null;
  vol: VolEstimate | null;
  /** Where the volatility history came from, e.g. "coin:market_chart?days=30". */
  volSource: string | null;
  /** Why volatility is missing, when it is. */
  volError: string | null;
}

const PRICE_REFRESH_MS = 60_000;
export const subjectKey = (s: CgSubject | null) => (!s ? "" : s.kind === "coin" ? `coin:${s.id}` : `sol:${s.address}:${s.pool}`);

async function loadSpot(s: CgSubject) {
  if (s.kind === "coin") {
    const c = await cg.coin(s.id);
    return { name: c.name, symbol: c.symbol, image: c.image, coinId: c.id, categoryIds: c.categoryIds, priceUsd: c.priceUsd, liquidityUsd: null, volume24hUsd: c.volume24hUsd, marketCapUsd: c.marketCapUsd, fdvUsd: c.fdvUsd, poolName: null, poolCreatedAt: null };
  }
  // the exact pool drives price, liquidity, volume and age; the token gives valuation
  const [p, t] = await Promise.all([cg.pool(s.pool, s.address), cg.token(s.address).catch(() => null)]);
  const coin = t?.coinId ? await cg.coin(t.coinId).catch(() => null) : null;
  return {
    coinId: t?.coinId ?? null,
    categoryIds: coin?.categoryIds ?? null,
    name: t?.name ?? p.name,
    symbol: t?.symbol ?? p.name.split(" ")[0] ?? "?",
    image: t?.image ?? null,
    priceUsd: p.priceUsd,
    liquidityUsd: p.reserveUsd,
    volume24hUsd: p.volume24hUsd,
    marketCapUsd: t?.marketCapUsd ?? null,
    fdvUsd: t?.fdvUsd ?? null,
    poolName: p.name,
    poolCreatedAt: p.createdAt,
  };
}

type Window = ReturnType<typeof historyWindow>;

async function loadVol(s: CgSubject, w: Window) {
  const h =
    s.kind === "coin"
      ? await cg.coinHistory(s.id, w.days)
      : await cg.poolHistory(s.pool, s.address, w.interval === "hourly" ? "hour" : "day", w.interval === "hourly" ? Math.min(1000, w.days * 24) : w.days);
  return { vol: realizedVol(h.points), volSource: h.source };
}

export function useCgInsight(subject: CgSubject | null, horizonSec: number) {
  const key = subjectKey(subject);
  // keyed by window, so a ticking clock doesn't refetch history every second
  const win = historyWindow(Math.max(0, horizonSec));
  const bucket = `${win.interval}:${win.days}`;
  const [spot, setSpot] = useState<{ key: string; data: Awaited<ReturnType<typeof loadSpot>> & { fetchedAt: number } } | null>(null);
  const [vol, setVol] = useState<{ key: string; vol: VolEstimate | null; volSource: string | null; volError: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!subject) return;
    let live = true;
    setError(null);
    const run = () =>
      loadSpot(subject)
        .then((d) => live && (setSpot({ key, data: { ...d, fetchedAt: Math.floor(Date.now() / 1000) } }), setError(null)))
        .catch((e: Error) => live && setError(e.message));
    run();
    const t = setInterval(run, PRICE_REFRESH_MS);
    return () => {
      live = false;
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    if (!subject) return;
    let live = true;
    const vkey = `${key}|${bucket}`;
    loadVol(subject, win)
      .then((v) => live && setVol({ key: vkey, ...v, volError: v.vol ? null : "Not enough CoinGecko price history to estimate volatility." }))
      .catch((e: Error) => live && setVol({ key: vkey, vol: null, volSource: null, volError: e.message }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, bucket]);

  const current = spot?.key === key ? spot.data : null;
  const v = vol?.key === `${key}|${bucket}` ? vol : null;
  // stable identity: only a new fetch result produces a new object (consumers pass it up via effects)
  const data = useMemo<CgInsight | null>(
    () => (subject && current ? { subject, ...current, vol: v?.vol ?? null, volSource: v?.volSource ?? null, volError: v ? v.volError : null } : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, current, v],
  );
  return { data, loading: !!subject && !current && !error, volLoading: !!subject && !v, error: subject ? error : null };
}

/** The CoinGecko correlation group (category, else coin, else token) for a subject. */
export function insightGroup(i: CgInsight | null) {
  if (!i) return null;
  return correlationGroup(i.categoryIds, i.coinId ? { id: i.coinId, symbol: i.symbol } : null, i.subject.kind === "onchain_token" ? { mint: i.subject.address, symbol: i.symbol } : undefined);
}

/** Model probability for `cmp strike` at `expiry`, or null when the inputs aren't real. */
export function fairProbability(i: CgInsight | null, strike: number, cmp: Cmp, expiry: number, now: number): number | null {
  if (!i || i.priceUsd === null || !(i.priceUsd > 0) || !(strike > 0) || !i.vol) return null;
  return probability(i.priceUsd, strike, i.vol.sigma, Math.max(0, expiry - now) / SECONDS_PER_YEAR, cmp);
}
