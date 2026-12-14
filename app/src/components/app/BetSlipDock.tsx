"use client";

/**
 * The floating bet slip. It slides in when the slip has legs; each market you
 * add arrives as dust flying from the button you tapped into its ticket, which
 * rebuilds left to right (coupon-dust checkout). Removing a leg dissolves it.
 * Odds come from @percsmarket/sdk; placing happens on /parlay.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { PRICE_SCALE, combinedOdds, legEntryPrice, toNumber, validateLegs } from "@percsmarket/sdk";
import { useChain } from "@/lib/chain/ChainProvider";
import { dissolveOut, flyDust, STOPS } from "@/lib/dust";
import { pct } from "@/lib/format";
import { LEG_WHY } from "@/lib/legErrors";
import { useMarketIndex } from "@/lib/useMarketIndex";
import { useSlip } from "@/lib/slip";
import { Ticket } from "./Ticket";

export function BetSlipDock() {
  const path = usePathname();
  const { risk } = useChain();
  const { picks, lastAdd, remove, clear } = useSlip();
  const { byAddress } = useMarketIndex();
  const [open, setOpen] = useState(true);
  const [leaving, setLeaving] = useState<string | null>(null);
  const refs = useRef(new Map<string, HTMLSpanElement>());
  const flown = useRef(0);

  const hidden = path.startsWith("/parlay") || picks.length === 0;

  const legs = useMemo(
    () =>
      picks.flatMap((p) => {
        const im = byAddress.get(p.market);
        return im ? [{ ...p, title: im.title, entry: legEntryPrice(p.side, im.m.mark, risk.openSpreadBps), correlationTag: im.m.correlationTag || undefined }] : [];
      }),
    [picks, byAddress, risk.openSpreadBps],
  );
  const odds = legs.length ? combinedOdds(legs.map((l) => l.entry)) : PRICE_SCALE;
  const implied = legs.length ? (PRICE_SCALE * PRICE_SCALE) / odds : PRICE_SCALE;
  const invalid = legs.length >= 2 ? validateLegs(legs, risk) : null;

  // a new leg from a visible button: open up, then fly its dust into the new ticket
  useEffect(() => {
    if (lastAdd && lastAdd.id !== flown.current) setOpen(true);
  }, [lastAdd]);
  useLayoutEffect(() => {
    if (!lastAdd || lastAdd.id === flown.current || hidden) return;
    const el = refs.current.get(lastAdd.market);
    if (!el) return; // ticket not rendered yet (market still loading); try again next render
    flown.current = lastAdd.id;
    flyDust({ from: lastAdd.from, to: el, stops: STOPS[lastAdd.side], seed: lastAdd.id % 100_000 });
  });

  const drop = async (market: string, side: "yes" | "no") => {
    const el = refs.current.get(market);
    setLeaving(market);
    if (el) await dissolveOut(el, STOPS[side]);
    remove(market);
    setLeaving(null);
  };

  return (
    <aside
      aria-label="Bet slip"
      aria-hidden={hidden}
      inert={hidden}
      className={`fixed inset-x-3 bottom-3 z-40 transition-[opacity,transform] duration-500 ease-[cubic-bezier(.22,1,.36,1)] sm:inset-x-auto sm:right-6 sm:bottom-6 sm:w-[360px] ${hidden ? "pointer-events-none translate-y-6 opacity-0" : "translate-y-0 opacity-100"}`}
    >
      <div className="glass glass-strong overflow-hidden rounded-[24px] shadow-[0_30px_80px_-30px_rgba(0,0,0,.9)]">
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left">
          <span className="text-[14px] font-semibold">Bet slip</span>
          <span className="num rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-bold">
            {picks.length}/{risk.maxLegs}
          </span>
          {legs.length >= 2 && <span className="num ml-auto text-[15px] font-bold text-white">{toNumber(odds).toFixed(2)}x</span>}
          <svg className={`size-4 shrink-0 text-white/60 transition-transform ${legs.length >= 2 ? "" : "ml-auto"} ${open ? "" : "rotate-180"}`} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
            <path d="M4 6l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>

        <div className={`grid transition-[grid-template-rows] duration-300 ease-[cubic-bezier(.65,0,.35,1)] ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
          <div className="min-h-0 overflow-hidden">
            <ul className="max-h-[42vh] space-y-2 overflow-y-auto px-3 pb-1">
              {picks.map((p) => {
                const leg = legs.find((l) => l.market === p.market);
                return (
                  <li key={p.market} className="flex items-center gap-2">
                    <Link href={`/markets/${p.market}`} className="min-w-0 flex-1" tabIndex={open ? 0 : -1}>
                      <Ticket
                        ref={(el) => {
                          if (el) refs.current.set(p.market, el);
                          else refs.current.delete(p.market);
                        }}
                        kind={p.side}
                        size="md"
                        seam={76}
                        tag={leg?.title ?? "Loading market…"}
                        code={p.side.toUpperCase()}
                        right={leg ? pct(leg.entry) : "…"}
                      />
                    </Link>
                    <button
                      type="button"
                      disabled={leaving === p.market}
                      onClick={() => drop(p.market, p.side)}
                      aria-label="Remove leg"
                      tabIndex={open ? 0 : -1}
                      className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-full bg-white/10 text-white/70 hover:bg-white/20 hover:text-white"
                    >
                      <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden>
                        <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                      </svg>
                    </button>
                  </li>
                );
              })}
            </ul>

            <div className="mt-2 border-t border-white/10 px-4 py-3">
              {invalid ? (
                <p className="mb-2 text-[12px] text-amber">{LEG_WHY[invalid]}</p>
              ) : legs.length >= 2 ? (
                <p className="num mb-2 flex justify-between text-[12px] text-white/60">
                  <span>{legs.length} legs · all must win</span>
                  <span>implied {pct(implied, 1)}</span>
                </p>
              ) : (
                <p className="mb-2 text-[12px] text-white/60">Add {2 - legs.length || 1} more market{2 - legs.length > 1 ? "s" : ""} to make a parlay.</p>
              )}
              <div className="flex gap-2">
                <Link
                  href="/parlay"
                  tabIndex={open ? 0 : -1}
                  className={`inline-flex h-10 flex-1 items-center justify-center rounded-full text-[14px] font-semibold transition ${legs.length >= 2 && !invalid ? "bg-white text-ink hover:bg-white/90" : "bg-white/10 text-white/80 hover:bg-white/15"}`}
                >
                  {legs.length >= 2 ? "Set stake & place" : "Open slip"}
                </Link>
                <button type="button" onClick={clear} tabIndex={open ? 0 : -1} className="h-10 cursor-pointer rounded-full px-4 text-[13px] text-white/55 hover:bg-white/10 hover:text-white">
                  Clear
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
