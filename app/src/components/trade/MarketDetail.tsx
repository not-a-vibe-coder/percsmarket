"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo } from "react";
import { USDC_UNIT, toNumber } from "@percsmarket/sdk";
import { useMarket, useNow, useQuestion } from "@/lib/chain/hooks";
import { explorerAddress } from "@/lib/env";
import { pct, shortAddr, timeLeft } from "@/lib/format";
import { feedSymbol, isTrading, marketCategory, marketTitle, statusLabel, strikeText } from "@/lib/markets";
import { marketModelRef } from "@/lib/coingecko/marketRef";
import { useCgInsight } from "@/lib/coingecko/useInsight";
import { useSlip } from "@/lib/slip";
import { Empty, Skeleton, Stat } from "@/components/app/ui";
import { CorrelationNote } from "./CorrelationNote";
import { FairOdds } from "./FairOdds";
import { RiskCard, leverageGuard } from "./RiskCard";
import { PriceChart } from "./PriceChart";
import { StrikeChart } from "./StrikeChart";
import { ResolutionPanel } from "./ResolutionPanel";
import { TradePanel } from "./TradePanel";
import { YourStake } from "./YourStake";

const CMP_WORD = { gt: "is above", gte: "is at or above", lt: "is below", lte: "is at or below" } as const;

export function MarketDetail({ address }: { address: string }) {
  const market = useMarket(address);
  const m = market.data;
  const q = useQuestion(m?.questionUri);
  const now = useNow();
  const params = useSearchParams();
  const { toggle, has } = useSlip();
  const model = useMemo(() => (m ? marketModelRef(m, q) : null), [m, q]);
  const insight = useCgInsight(model?.subject ?? null, m ? m.expiry - now : 0);

  if (market.loading && !m) {
    return (
      <div className="grid gap-5 lg:grid-cols-[1fr_400px]">
        <Skeleton className="h-[420px]" />
        <Skeleton className="h-[520px]" />
      </div>
    );
  }
  if (!m) return <Empty title="Market not found" body={market.error ?? "This address isn't a Percsmarket market on this cluster."} cta={{ href: "/markets", label: "All markets" }} />;

  const cat = marketCategory(m, q);
  const trading = isTrading(m, now);
  const liquidity = m.rYes < m.rNo ? m.rYes : m.rNo;

  return (
    <div>
      <Link href="/markets" className="text-[13px] text-white/55 hover:text-white">
        ← Markets
      </Link>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] font-semibold tracking-[0.12em] uppercase">
        <span className="rounded-full px-2 py-0.5" style={{ background: `${cat.accent}22`, color: cat.accent }}>
          {cat.label}
        </span>
        <span className="text-white/45">{m.feed ? `Pyth · ${feedSymbol(m.feed.feedId)}` : "Creator-resolved"}</span>
        <span className={`rounded-full px-2 py-0.5 normal-case ${trading ? "bg-yes/15 text-yes" : "bg-white/10 text-white/70"}`}>{statusLabel(m, now)}</span>
      </div>
      <h1 className="mt-2 max-w-3xl text-[clamp(24px,3.4vw,38px)] leading-tight font-bold tracking-tight">{marketTitle(m, q)}</h1>
      {q?.description && <p className="mt-2 max-w-3xl text-[15px] text-white/60">{q.description}</p>}

      <div className="mt-6 grid gap-5 lg:grid-cols-[1fr_400px]">
        <div className="min-w-0 space-y-5">
          <div className="glass grid grid-cols-2 gap-4 rounded-[24px] p-5 sm:grid-cols-4" data-tour="odds">
            <Stat label="YES" value={pct(m.spot, 1)} tone="yes" />
            <Stat label="Mark (TWAP)" value={pct(m.mark, 1)} />
            <Stat label={trading ? "Expires in" : "Expired"} value={trading ? timeLeft(m.expiry - now) : new Date(m.expiry * 1000).toLocaleDateString()} />
            <Stat label="Pool depth" value={`$${toNumber(liquidity, USDC_UNIT).toLocaleString("en-US", { maximumFractionDigits: 0 })}`} />
          </div>
          <PriceChart market={m.address} live={m.spot} />
          {model && (
            <div data-tour="strike-chart">
              <StrikeChart model={model} insight={insight.data} expiry={m.expiry} now={now} />
            </div>
          )}
          {model && (
            <div data-tour="fair-odds">
              <FairOdds m={m} model={model} insight={insight} now={now} />
            </div>
          )}
          {model && (
            <div data-tour="risk-card">
              <RiskCard insight={insight} now={now} />
            </div>
          )}
          <YourStake m={m} />
          <div data-tour="resolution">
            <ResolutionPanel m={m} reference={model?.reference ?? null} />
          </div>
          <div className="glass rounded-[24px] p-5 text-[13px] text-white/60">
            <div className="grid gap-2 sm:grid-cols-2">
              {m.feed && (
                <p>
                  Resolves YES if {feedSymbol(m.feed.feedId)} {CMP_WORD[m.feed.cmp]} {strikeText(m.feed.strike, m.feed.expo)} at expiry.
                </p>
              )}
              {q?.resolutionSource && <p>Source: {q.resolutionSource}</p>}
              <CorrelationNote m={m} insight={model?.origin === "reference" ? insight.data : null} />
              <p>
                Open interest:{" "}
                <span className="num">
                  ${toNumber(m.oiYes, USDC_UNIT).toFixed(0)} YES · ${toNumber(m.oiNo, USDC_UNIT).toFixed(0)} NO
                </span>
              </p>
              <p>
                Creator{" "}
                <a className="num underline-offset-2 hover:underline" href={explorerAddress(m.creator)} target="_blank" rel="noreferrer">
                  {shortAddr(m.creator)}
                </a>{" "}
                · market{" "}
                <a className="num underline-offset-2 hover:underline" href={explorerAddress(m.address)} target="_blank" rel="noreferrer">
                  {shortAddr(m.address)}
                </a>
              </p>
            </div>
          </div>
        </div>

        <aside className="space-y-3 lg:sticky lg:top-24 lg:self-start">
          <TradePanel m={m} initialSide={params.get("side") === "no" ? "no" : "yes"} initialPicked={params.get("side") === "yes" || params.get("side") === "no"} guard={model ? leverageGuard(insight, now) : null} />
          {trading && (
            <div className="grid grid-cols-2 gap-2" data-tour="parlay-add">
              {(["yes", "no"] as const).map((s) => (
                <button
                  key={s}
                  onClick={(e) => toggle({ market: m.address, side: s }, e.currentTarget)}
                  className={`pm-fill pm-fill-light cursor-pointer rounded-full border px-3 py-2 text-[13px] font-semibold ${has(m.address, s) ? "border-pink bg-pink text-white" : "border-white/15 text-white/75"}`}
                >
                  {has(m.address, s) ? `✓ ${s.toUpperCase()} in slip` : `+ ${s.toUpperCase()} to parlay`}
                </button>
              ))}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
