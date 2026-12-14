"use client";

/** CoinGecko risk card: liquidity, volume, volatility, valuation, pool age, and the UI leverage guard. */
import { CgCredit } from "@/components/app/CgCredit";
import { ELEVATED_LEVERAGE_CAP, assessRisk, type RiskAssessment } from "@percsmarket/sdk/model";
import { age, usdCompact } from "@/lib/coingecko/format";
import type { CgInsight } from "@/lib/coingecko/useInsight";
import { Panel, Skeleton, Stat } from "@/components/app/ui";

export interface Insight {
  data: CgInsight | null;
  loading: boolean;
  volLoading: boolean;
  error: string | null;
}

export interface LeverageGuard {
  cap: number;
  reason: string;
}

/** Risk tier from the CoinGecko data loaded so far. */
export function insightRisk(i: CgInsight, now: number): RiskAssessment {
  return assessRisk({ kind: i.subject.kind, liquidityUsd: i.liquidityUsd, volume24hUsd: i.volume24hUsd, sigma: i.vol?.sigma ?? null, poolCreatedAt: i.poolCreatedAt }, now);
}

/**
 * The UI-only leverage cap for a CoinGecko-modelled market. Until the data is in
 * (or if CoinGecko is down) leverage is held at the elevated cap rather than left open.
 */
export function leverageGuard(insight: Insight, now: number): LeverageGuard | null {
  const i = insight.data;
  if (!i || insight.volLoading) return { cap: ELEVATED_LEVERAGE_CAP, reason: insight.error ? `CoinGecko risk data unavailable (${insight.error})` : "Loading CoinGecko risk data" };
  const r = insightRisk(i, now);
  return r.leverageCap === null ? null : { cap: r.leverageCap, reason: r.reasons[0] ?? "Elevated risk" };
}

const TIER_STYLE = { normal: "bg-yes/15 text-yes", elevated: "bg-amber/15 text-amber", high: "bg-no/15 text-no" } as const;

export function RiskCard({ insight, now, title = "Risk (CoinGecko)" }: { insight: Insight; now: number; title?: string }) {
  const i = insight.data;
  const risk = i && !insight.volLoading ? insightRisk(i, now) : null;
  return (
    <Panel title={title} action={risk && <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${TIER_STYLE[risk.tier]}`}>{risk.tier} risk</span>}>
      {insight.loading ? (
        <Skeleton className="h-20" />
      ) : !i ? (
        <p className="text-[14px] text-white/60">CoinGecko data unavailable{insight.error ? `: ${insight.error}` : "."} Leverage is held at {ELEVATED_LEVERAGE_CAP}x in the app until it loads.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            {i.subject.kind === "onchain_token" && <Stat label="Pool liquidity" value={usdCompact(i.liquidityUsd)} />}
            <Stat label={i.subject.kind === "onchain_token" ? "Pool vol 24h" : "Volume 24h"} value={usdCompact(i.volume24hUsd)} />
            <Stat label="Realized vol" value={insight.volLoading ? "…" : i.vol ? `${(i.vol.sigma * 100).toFixed(0)}%` : "n/a"} />
            <Stat label="Market cap" value={usdCompact(i.marketCapUsd)} />
            <Stat label="FDV" value={usdCompact(i.fdvUsd)} />
            {i.subject.kind === "onchain_token" && <Stat label="Pool age" value={age(i.poolCreatedAt, now)} />}
          </div>
          {i.poolName && <p className="mt-3 truncate text-[12px] text-white/45">Pool: {i.poolName}</p>}
          {risk && risk.reasons.length > 0 && (
            <ul className="mt-3 space-y-1 text-[13px] text-amber">
              {risk.reasons.map((r) => (
                <li key={r}>• {r}</li>
              ))}
            </ul>
          )}
          {risk && (
            <p className="mt-3 text-[12px] text-white/55">
              {risk.leverageCap === null
                ? "No extra leverage limit: only the on-chain decay cap applies."
                : `The app caps leverage at ${risk.leverageCap}x for this market. This is a UI guard; the on-chain cap is unchanged.`}
            </p>
          )}
          <CgCredit className="mt-3" />
        </>
      )}
    </Panel>
  );
}
