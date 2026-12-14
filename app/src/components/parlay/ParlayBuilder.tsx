"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { PRICE_SCALE, USDC_UNIT, combinedOdds, legEntryPrice, potentialPayout, toNumber, validateLegs } from "@percsmarket/sdk";
import { useChain } from "@/lib/chain/ChainProvider";
import { useNow, usePortfolio, useWalletBalances } from "@/lib/chain/hooks";
import { parseUsd, pct, usd } from "@/lib/format";
import { isTrading } from "@/lib/markets";
import { useMarketIndex } from "@/lib/useMarketIndex";
import { useSlip } from "@/lib/slip";
import { AmountInput, Empty, Panel, Skeleton } from "@/components/app/ui";
import { OrderTicket, type OrderReceipt } from "@/components/trade/OrderTicket";
import { ParlaySlip, type SlipLeg } from "@/components/trade/ParlaySlip";
import { TicketCard } from "./TicketCard";
import { LEG_WHY as WHY } from "@/lib/legErrors";
import { Ticket } from "@/components/app/Ticket";
import { dissolveOut, STOPS } from "@/lib/dust";


export function ParlayBuilder() {
  const { client, owner, risk, send } = useChain();
  const { picks, remove, toggle, clear } = useSlip();
  const { byAddress, loading } = useMarketIndex();
  const balances = useWalletBalances();
  const portfolio = usePortfolio();
  const now = useNow();
  const [stake, setStake] = useState("10");
  const legRefs = useRef(new Map<string, HTMLSpanElement>());
  const stakeValue = parseUsd(stake);

  const legs: SlipLeg[] = useMemo(
    () =>
      picks.flatMap((p) => {
        const im = byAddress.get(p.market);
        if (!im) return [];
        return [{ market: p.market, side: p.side, entry: legEntryPrice(p.side, im.m.mark, risk.openSpreadBps), mark: im.m.mark, state: "open" as const, correlationTag: im.m.correlationTag || undefined, label: im.title, accent: im.accent }];
      }),
    [picks, byAddress, risk.openSpreadBps],
  );

  const closed = legs.filter((l) => !isTrading(byAddress.get(l.market)!.m, now));
  const invalid = validateLegs(legs, risk);
  const entries = legs.map((l) => l.entry);
  const payout = stakeValue && legs.length ? potentialPayout(stakeValue, entries, risk) : 0n;
  const odds = legs.length ? combinedOdds(entries) : PRICE_SCALE;
  const prob = legs.length ? (PRICE_SCALE * PRICE_SCALE) / odds : PRICE_SCALE;
  const wallet = balances.data?.usdc ?? 0n;

  let blocked: string | undefined;
  if (!owner) blocked = "Connect your wallet to place a parlay.";
  else if (closed.length) blocked = `${closed.length === 1 ? "One leg has" : `${closed.length} legs have`} stopped trading. Remove ${closed.length === 1 ? "it" : "them"} to continue.`;
  else if (invalid) blocked = WHY[invalid];
  else if (!stakeValue) blocked = "Enter a stake.";
  else if (stakeValue > wallet) blocked = `You have ${usd(wallet)} USDC. Grab test USDC from the faucet.`;
  else if (payout >= risk.maxPayoutPerTicket) blocked = `Payout is capped at ${usd(risk.maxPayoutPerTicket, 0)} per ticket; lower the stake.`;

  const place = async (): Promise<OrderReceipt> => {
    if (!owner || !stakeValue) throw new Error("Enter a stake first.");
    const { ixs } = await client.placeParlay(owner, legs.map((l) => ({ market: new PublicKey(l.market), side: l.side })), stakeValue);
    const signature = await send(ixs, `Place ${legs.length}-leg parlay`);
    return { title: "Parlay placed", lines: [`${legs.length} legs · ${usd(stakeValue)} staked`, `Pays ${usd(payout)} if every leg wins`], signature };
  };

  const tickets = (portfolio.data?.tickets ?? []).filter((t) => t.status === "open" || t.status === "won").slice(0, 6);

  return (
    <div>
      <h1 className="text-[clamp(28px,4vw,44px)] font-bold tracking-tight">Parlay</h1>
      <p className="mt-1 max-w-2xl text-[15px] text-white/60">
        Stack 2–{risk.maxLegs} legs from different markets. Odds multiply, there&apos;s no extra leverage, and you can cash out live before the legs resolve.
      </p>

      <div className="mt-6 grid gap-5 lg:grid-cols-[1fr_420px]">
        <div className="min-w-0 space-y-5">
          <Panel title={`Your slip · ${picks.length}/${risk.maxLegs}`} action={picks.length > 0 && <button onClick={clear} className="cursor-pointer text-[13px] text-white/55 hover:text-white">Clear</button>}>
            {loading ? (
              <Skeleton className="h-32" />
            ) : picks.length === 0 ? (
              <Empty title="Your slip is empty" body="Tap + on any market to add it as a leg." cta={{ href: "/markets", label: "Browse markets" }} />
            ) : (
              <ul className="grid gap-2 sm:grid-cols-2">
                {picks.map((p) => {
                  const im = byAddress.get(p.market);
                  const leg = legs.find((l) => l.market === p.market);
                  return (
                    <li key={p.market} className="flex items-center gap-2">
                      <Link href={`/markets/${p.market}`} className="min-w-0 flex-1">
                        <Ticket
                          ref={(el) => {
                            if (el) legRefs.current.set(p.market, el);
                            else legRefs.current.delete(p.market);
                          }}
                          kind={p.side}
                          seam={76}
                          tag={im?.title ?? "Market not found"}
                          code={p.side.toUpperCase()}
                          right={leg ? pct(leg.entry) : "—"}
                        />
                      </Link>
                      <div className="flex shrink-0 flex-col gap-1">
                        <button
                          onClick={() => toggle({ market: p.market, side: p.side === "yes" ? "no" : "yes" })}
                          title="Switch side"
                          aria-label={`Switch to ${p.side === "yes" ? "NO" : "YES"}`}
                          className="grid size-6 cursor-pointer place-items-center rounded-full bg-white/10 text-[11px] text-white/70 hover:bg-white/20 hover:text-white"
                        >
                          ⇄
                        </button>
                        <button
                          onClick={async () => {
                            const el = legRefs.current.get(p.market);
                            if (el) await dissolveOut(el, STOPS[p.side]);
                            remove(p.market);
                          }}
                          aria-label="Remove leg"
                          className="grid size-6 cursor-pointer place-items-center rounded-full bg-white/10 text-white/70 hover:bg-white/20 hover:text-white"
                        >
                          ×
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          {owner && tickets.length > 0 && (
            <Panel title="Live tickets" action={<Link href="/portfolio#tickets" className="text-[13px] text-white/55 hover:text-white">All tickets →</Link>}>
              <div className="grid gap-3 sm:grid-cols-2">
                {tickets.map((t) => (
                  <TicketCard key={t.address} t={t} index={byAddress} />
                ))}
              </div>
            </Panel>
          )}
        </div>

        <aside className="space-y-3 lg:sticky lg:top-24 lg:self-start">
          {legs.length > 0 && <ParlaySlip legs={legs} stake={stakeValue ?? 0n} params={risk} />}
          <div className="glass rounded-[26px] p-4 sm:p-5">
            <AmountInput label="Stake" value={stake} onChange={setStake} invalid={!!stakeValue && !!blocked} hint={owner && <span className="num">Wallet {usd(wallet)}</span>} max={owner ? () => setStake(toNumber(wallet, USDC_UNIT).toString()) : undefined} />
            <div className="mt-4">
              <OrderTicket
                code="PARLAY"
                kind="parlay"
                picked={legs.length > 0}
                percent={legs.length ? toNumber(prob) * 100 : undefined}
                tint="#ec4899"
                total={toNumber(stakeValue ?? 0n, USDC_UNIT)}
                note={legs.length ? `Pays ${usd(payout)} · ${toNumber(odds).toFixed(2)}x` : "Add legs to see the payout"}
                label="Place parlay"
                disabled={!!blocked}
                disabledReason={blocked}
                onPlace={place}
                onReset={() => clear()}
                resetLabel="Build another"
              />
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
