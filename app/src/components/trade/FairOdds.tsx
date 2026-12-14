"use client";

/** Volatility-model probability next to the pool's price, with the gap in points. */
import { CgCredit } from "@/components/app/CgCredit";
import { toNumber } from "@percsmarket/sdk";
import type { MarketView } from "@/lib/chain/decode";
import { prob, usdPrice } from "@/lib/coingecko/format";
import type { MarketModelRef } from "@/lib/coingecko/marketRef";
import { fairProbability, type CgInsight } from "@/lib/coingecko/useInsight";
import { Panel, Skeleton, Stat } from "@/components/app/ui";

/** Gaps smaller than this (points) read as "in line with the model". */
export const IN_LINE_PTS = 2;

export function gapNote(marketYes: number, modelYes: number) {
  const gap = (marketYes - modelYes) * 100;
  if (Math.abs(gap) < IN_LINE_PTS) return { gap, text: "The market prices YES in line with the volatility model." };
  return { gap, text: `The market prices YES ${Math.abs(gap).toFixed(0)} pts ${gap > 0 ? "above" : "below"} the volatility model.` };
}

export function FairOdds({ m, model: r, insight, now }: { m: MarketView; model: MarketModelRef; insight: { data: CgInsight | null; loading: boolean; volLoading: boolean; error: string | null }; now: number }) {
  const i = insight.data;
  const expired = now >= m.expiry;
  const model = expired ? null : fairProbability(i, r.strike, r.cmp, m.expiry, now);
  const marketYes = toNumber(m.mark);
  const note = model === null ? null : gapNote(marketYes, model);

  return (
    <Panel title="Fair odds vs market">
      {insight.loading ? (
        <Skeleton className="h-20" />
      ) : !i ? (
        <p className="text-[14px] text-white/60">CoinGecko data is unavailable right now{insight.error ? `: ${insight.error}` : "."} No model odds shown.</p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-4">
            <Stat label="Market (mark)" value={prob(marketYes, 1)} />
            <Stat label="Model" value={expired ? "n/a" : insight.volLoading ? "…" : prob(model, 1)} />
            <Stat label="Gap" value={note ? `${note.gap > 0 ? "+" : ""}${note.gap.toFixed(1)} pts` : "n/a"} tone={note && Math.abs(note.gap) >= IN_LINE_PTS ? "warn" : undefined} />
          </div>
          <p className="mt-3 text-[14px] text-white/75">
            {expired
              ? "The market has expired, so the model no longer applies."
              : note
                ? note.text
                : (i.volError ?? (i.priceUsd === null ? "CoinGecko has no live price for this token." : "Loading volatility…"))}
          </p>
          <p className="num mt-2 text-[11px] text-white/40">
            {i.symbol} {usdPrice(i.priceUsd)} · strike {usdPrice(r.strike)}
            {i.vol ? ` · σ ${(i.vol.sigma * 100).toFixed(0)}% from ${i.vol.returns} ${i.vol.periodSec >= 86_400 ? "daily" : "hourly"} returns` : ""} · driftless lognormal
            {r.origin === "pyth" ? " · modelled on CoinGecko, resolves from Pyth" : ""}
          </p>
          <p className="mt-1 text-[11px] text-white/40">A statistical model from past volatility, not a forecast and not advice.</p>
          <CgCredit className="mt-2" />
        </>
      )}
    </Panel>
  );
}
