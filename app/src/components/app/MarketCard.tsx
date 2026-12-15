"use client";

import Link from "next/link";
import type { QuestionMeta } from "@percsmarket/sdk";
import type { MarketView } from "@/lib/chain/decode";
import { pct, timeLeft } from "@/lib/format";
import { isTrading, marketCategory, marketTitle, statusLabel } from "@/lib/markets";
import { useSlip } from "@/lib/slip";

export function MarketCard({ m, q, now }: { m: MarketView; q: QuestionMeta | null | undefined; now: number }) {
  const cat = marketCategory(m, q);
  const { toggle, has } = useSlip();
  const trading = isTrading(m, now);
  const yes = m.spot;
  return (
    <article data-tour="market-card" className="glass group relative flex flex-col rounded-[24px] p-5 transition hover:bg-white/[.09]">
      <div className="flex items-center gap-2 text-[11px] font-semibold tracking-[0.12em] uppercase">
        <span className="rounded-full px-2 py-0.5" style={{ background: `${cat.accent}22`, color: cat.accent }}>
          {cat.label}
        </span>
        <span className="text-white/45">{m.kind === "feed" ? "Pyth feed" : "Creator"}</span>
        <span className="num ml-auto text-white/55 normal-case">{trading ? timeLeft(m.expiry - now) : statusLabel(m, now)}</span>
      </div>

      <Link href={`/markets/${m.address}`} className="mt-3 block text-[17px] leading-snug font-semibold text-white after:absolute after:inset-0 after:content-['']">
        {q === undefined ? <span className="inline-block h-5 w-3/4 animate-pulse rounded bg-white/10" /> : marketTitle(m, q)}
      </Link>

      <div className="mt-auto pt-5">
        <div className="mb-2 flex items-baseline justify-between">
          <span className="num text-[28px] font-bold">{pct(yes)}</span>
          <span className="text-[12px] text-white/50">chance YES</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-no/35">
          <div className="h-full rounded-full bg-yes transition-[width] duration-700" style={{ width: pct(yes, 2) }} />
        </div>
        <div className="relative z-10 mt-4 grid grid-cols-[1fr_1fr_auto] gap-2">
          <Link href={`/markets/${m.address}?side=yes`} className="num rounded-full bg-yes/15 py-2 text-center text-[13px] font-bold text-yes hover:bg-yes/25">
            YES {pct(yes)}
          </Link>
          <Link href={`/markets/${m.address}?side=no`} className="num rounded-full bg-no/15 py-2 text-center text-[13px] font-bold text-no hover:bg-no/25">
            NO {pct(1_000_000n - yes)}
          </Link>
          <button
            disabled={!trading}
            onClick={(e) => toggle({ market: m.address, side: "yes" }, e.currentTarget)}
            title={has(m.address) ? "Remove from parlay slip" : "Add YES to parlay slip"}
            className={`pm-fill pm-fill-light cursor-pointer rounded-full px-3 text-[13px] font-bold disabled:cursor-not-allowed disabled:opacity-35 ${has(m.address) ? "bg-pink text-white" : "bg-white/10 text-white"}`}
          >
            {has(m.address) ? "✓" : "+"}
          </button>
        </div>
      </div>
    </article>
  );
}
