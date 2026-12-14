"use client";

/** Trending launchpad: CoinGecko trending coins, trending Solana pools and new pools, each one click from a market. */
import Link from "next/link";
import { useEffect, useState } from "react";
import { cg } from "@/lib/coingecko/browser";
import { usdCompact, usdPrice } from "@/lib/coingecko/format";
import { prefillHref } from "@/lib/coingecko/prefill";
import type { TrendCard, Trending } from "@/lib/coingecko/types";
import { CgCredit } from "./CgCredit";
import { Skeleton, Tabs } from "./ui";

type Section = "trendingPools" | "newPools" | "coins";
const LABEL: Record<Section, string> = { trendingPools: "Trending on Solana", newPools: "New pools", coins: "Trending coins" };

export function TrendingStrip() {
  const [data, setData] = useState<Trending | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<Section>("trendingPools");

  useEffect(() => {
    let live = true;
    const load = () =>
      cg
        .trending()
        .then((d) => live && (setData(d), setErr(null)))
        .catch((e: Error) => live && setErr(e.message));
    load();
    const t = setInterval(load, 5 * 60_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, []);

  const now = Math.floor(Date.now() / 1000);
  const cards = data?.[tab] ?? [];
  return (
    <section className="glass rounded-[24px] p-4 sm:p-5" aria-label="Trending launchpad">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[15px] font-semibold tracking-tight text-white/90">Launchpad · make a market on what&apos;s moving</h2>
        <Tabs<Section> value={tab} onChange={setTab} items={(Object.keys(LABEL) as Section[]).map((id) => ({ id, label: LABEL[id] }))} className="w-full sm:w-auto" />
      </header>
      {!data && !err ? (
        <Skeleton className="h-36" />
      ) : err && !data ? (
        <p className="text-[13px] text-white/55">CoinGecko trending data is unavailable: {err}</p>
      ) : data!.failed.includes(tab) ? (
        <p className="text-[13px] text-white/55">This list didn&apos;t load from CoinGecko. Try another tab.</p>
      ) : cards.length === 0 ? (
        <p className="text-[13px] text-white/55">Nothing here right now.</p>
      ) : (
        <ul className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-2">
          {cards.map((c) => (
            <Card key={`${c.kind}:${c.id ?? c.address}`} c={c} now={now} />
          ))}
        </ul>
      )}
      <CgCredit className="mt-2" />
    </section>
  );
}

function Card({ c, now }: { c: TrendCard; now: number }) {
  const up = (c.change24hPct ?? 0) >= 0;
  return (
    <li className="flex w-[210px] shrink-0 snap-start flex-col rounded-2xl border border-white/10 bg-black/25 p-3.5">
      <div className="flex items-center gap-2">
        {c.image ? <img src={c.image} alt="" width={26} height={26} className="rounded-full" /> : <span className="size-[26px] rounded-full bg-white/10" />}
        <div className="min-w-0">
          <p className="truncate text-[14px] font-semibold">{c.symbol}</p>
          <p className="truncate text-[11px] text-white/45">{c.poolName ?? c.name}</p>
        </div>
      </div>
      <div className="num mt-3 flex items-baseline justify-between">
        <span className="text-[16px] font-bold">{usdPrice(c.priceUsd)}</span>
        <span className={`text-[12px] font-semibold ${c.change24hPct === null ? "text-white/40" : up ? "text-yes" : "text-no"}`}>
          {c.change24hPct === null ? "n/a" : `${up ? "+" : ""}${c.change24hPct.toFixed(1)}%`}
        </span>
      </div>
      <p className="num mt-1 text-[11px] text-white/50">{c.kind === "coin" ? "Listed coin · liquidity n/a" : `Liquidity ${usdCompact(c.liquidityUsd)}`}</p>
      <Link
        href={prefillHref(c, now)}
        className={`mt-3 inline-flex h-8 items-center justify-center rounded-full text-[12px] font-semibold ${c.priceUsd === null ? "pointer-events-none bg-white/10 text-white/40" : "bg-white text-ink hover:bg-white/90"}`}
        aria-disabled={c.priceUsd === null}
      >
        Make a market
      </Link>
    </li>
  );
}
