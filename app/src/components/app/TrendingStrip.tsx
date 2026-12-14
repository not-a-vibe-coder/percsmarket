"use client";

/**
 * Trending launchpad, in Slipway's trend-card pattern: a plain section head with
 * underline tabs and arrow controls, then a snap carousel of cards that are one
 * link each (big square token tile, rank + name, price and 24h change, a muted
 * detail line). Tapping a card pre-fills /create.
 */
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cg } from "@/lib/coingecko/browser";
import { usdCompact, usdPrice } from "@/lib/coingecko/format";
import { prefillHref } from "@/lib/coingecko/prefill";
import type { TrendCard, Trending } from "@/lib/coingecko/types";
import { CG_CREDIT_URL } from "./CgCredit";

type Section = "trendingPools" | "newPools" | "coins";
const LABEL: Record<Section, string> = { trendingPools: "Trending on Solana", newPools: "New pools", coins: "Trending coins" };
const NOTE: Record<Section, string> = {
  trendingPools: "Solana pools ranked by CoinGecko on-chain activity",
  newPools: "Solana pools created in the last 48 hours",
  coins: "Most searched coins on CoinGecko, last 24 hours",
};

export function TrendingStrip() {
  const [data, setData] = useState<Trending | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<Section>("trendingPools");
  const rail = useRef<HTMLOListElement>(null);

  useEffect(() => {
    let live = true;
    const load = () =>
      cg
        .trending()
        .then((d) => live && (setData(d), setErr(null)))
        .catch((e: Error) => live && setErr(e.message));
    load();
    const t = setInterval(() => !document.hidden && load(), 5 * 60_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, []);

  useEffect(() => rail.current?.scrollTo({ left: 0 }), [tab]);

  const now = Math.floor(Date.now() / 1000);
  const cards = data?.[tab] ?? [];
  const scroll = (dir: 1 | -1) => rail.current?.scrollBy({ left: dir * 400, behavior: "smooth" });

  return (
    <section aria-labelledby="launchpad-title" className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id="launchpad-title" className="text-[21px] font-semibold tracking-tight">
            Make a market on what&apos;s moving
          </h2>
          <p className="mt-1 text-[12px] text-white/50">{NOTE[tab]} · tap a token to pre-fill a market</p>
        </div>
        <div className="flex gap-2">
          {(
            [
              [-1, ChevronLeft, "Previous"],
              [1, ChevronRight, "Next"],
            ] as const
          ).map(([dir, Icon, label]) => (
            <button key={label} type="button" onClick={() => scroll(dir)} aria-label={`${label} tokens`} className="grid size-[34px] cursor-pointer place-items-center rounded-full border border-white/15 text-white/75 transition hover:bg-white/10 hover:text-white">
              <Icon size={15} aria-hidden />
            </button>
          ))}
        </div>
      </div>

      <div role="tablist" aria-label="Launchpad lists" className="mt-3 mb-4 flex gap-2 overflow-x-auto border-b border-white/10">
        {(Object.keys(LABEL) as Section[]).map((id) => (
          <button
            key={id}
            role="tab"
            type="button"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`-mb-px shrink-0 cursor-pointer border-b-2 px-4 py-2.5 text-[14px] whitespace-nowrap transition ${tab === id ? "border-pink font-semibold text-white" : "border-transparent text-white/55 hover:text-white/85"}`}
          >
            {LABEL[id]}
          </button>
        ))}
      </div>

      {!data && !err ? (
        <div className="flex gap-4 overflow-hidden">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="w-[184px] shrink-0">
              <div className="size-[184px] animate-pulse rounded-[20px] bg-white/[.06]" />
              <div className="mt-3 h-4 w-3/4 animate-pulse rounded bg-white/[.06]" />
              <div className="mt-2 h-5 w-1/2 animate-pulse rounded bg-white/[.06]" />
            </div>
          ))}
        </div>
      ) : err && !data ? (
        <p className="py-8 text-[13px] text-white/55">CoinGecko trending data is unavailable: {err}</p>
      ) : data!.failed.includes(tab) ? (
        <p className="py-8 text-[13px] text-white/55">This list didn&apos;t load from CoinGecko. Try another tab.</p>
      ) : cards.length === 0 ? (
        <p className="py-8 text-[13px] text-white/55">Nothing here right now.</p>
      ) : (
        <ol ref={rail} className="flex snap-x snap-proximity gap-4 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label={LABEL[tab]}>
          {cards.map((c, i) => (
            <li key={`${c.kind}:${c.id ?? c.address}`} className="shrink-0 snap-start">
              <TrendTile c={c} rank={i + 1} now={now} />
            </li>
          ))}
        </ol>
      )}

      <p className="mt-3 text-[11px] text-white/40">
        Prices and liquidity: CoinGecko{data ? ` · refreshed every 5 min` : ""}. Not a recommendation. Powered by{" "}
        <a href={CG_CREDIT_URL} target="_blank" rel="noreferrer" className="font-semibold text-white/65 underline-offset-2 hover:text-white hover:underline">
          CoinGecko API
        </a>
      </p>
    </section>
  );
}

function TrendTile({ c, rank, now }: { c: TrendCard; rank: number; now: number }) {
  const [imgOk, setImgOk] = useState(!!c.image);
  const up = (c.change24hPct ?? 0) >= 0;
  const body = (
    <>
      <span className="relative grid size-[150px] place-items-center overflow-hidden rounded-[20px] border border-white/10 bg-[linear-gradient(140deg,#3b2148,#140c1c)] transition duration-300 group-hover:-translate-y-0.5 group-hover:border-white/25 sm:size-[184px]">
        <span className="font-display text-[45px] font-bold text-amber-100/80">{c.symbol.slice(0, 2)}</span>
        {c.image && imgOk && <img src={c.image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setImgOk(false)} className="absolute inset-0 size-full object-cover" />}
      </span>
      <span className="mt-3 block truncate text-[15px] font-semibold">
        <small className="num mr-1 text-[11px] font-normal text-white/45">{rank}</small>
        {c.symbol}
        <small className="ml-1.5 text-[12px] font-normal text-white/45">{c.name !== c.symbol ? c.name : ""}</small>
      </span>
      <span className="mt-1 flex items-baseline gap-2">
        <b className="num text-[19px] tracking-[-0.03em]">{usdPrice(c.priceUsd)}</b>
        <small className={`num text-[12px] font-semibold ${c.change24hPct === null ? "text-white/40" : up ? "text-yes" : "text-no"}`}>
          {c.change24hPct === null ? "n/a" : `${up ? "+" : ""}${c.change24hPct.toFixed(1)}%`}
        </small>
      </span>
      <small className="num mt-1 block truncate text-[11px] text-white/45">{c.kind === "coin" ? "Listed coin · CoinGecko price" : `Liq ${usdCompact(c.liquidityUsd)} · ${c.poolName ?? "Solana pool"}`}</small>
    </>
  );
  if (c.priceUsd === null)
    return (
      <div className="w-[150px] opacity-60 sm:w-[184px]" title="No price from CoinGecko, so no market can be suggested">
        {body}
      </div>
    );
  return (
    <Link href={prefillHref(c, now)} className="group block w-[150px] text-left outline-none focus-visible:[&>span:first-child]:ring-2 focus-visible:[&>span:first-child]:ring-pink sm:w-[184px]" aria-label={`Make a market on ${c.symbol}`}>
      {body}
    </Link>
  );
}
