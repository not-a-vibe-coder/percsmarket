"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { PRICE_SCALE, USDC_UNIT, combinedOdds, legEntryPrice, potentialPayout, toNumber, validateLegs, type LegValidationError } from "@percsmarket/sdk";
import { useChain } from "@/lib/chain/ChainProvider";
import { useNow, usePortfolio, useWalletBalances } from "@/lib/chain/hooks";
import { parseUsd, pct, usd } from "@/lib/format";
import { isTrading } from "@/lib/markets";
import { useMarketIndex } from "@/lib/useMarketIndex";
import { useSlip } from "@/lib/slip";
import { AmountInput, Empty, Panel, SideBadge, Skeleton } from "@/components/app/ui";
import { OrderTicket, type OrderReceipt } from "@/components/trade/OrderTicket";
import { ParlaySlip, type SlipLeg } from "@/components/trade/ParlaySlip";
import { TicketCard } from "./TicketCard";

const WHY: Record<LegValidationError, string> = {
  TooFewLegs: "A parlay needs at least 2 legs. Add markets from the Markets page.",
  TooManyLegs: "Too many legs for one ticket.",
  DuplicateLeg: "Two legs from the same market can't go on one ticket.",
  CorrelatedLegs: "Two of these legs are in the same correlation group (for CoinGecko markets, the same category, e.g. two Meme markets), so they can't share a ticket. Remove one.",
  PriceOutOfBand: "One leg is priced too close to 0% or 100% to be a parlay leg.",
};

export function ParlayBuilder() {
  const { client, owner, risk, send } = useChain();
  const { picks, remove, toggle, clear } = useSlip();
  const { byAddress, loading } = useMarketIndex();
  const balances = useWalletBalances();
  const portfolio = usePortfolio();
  const now = useNow();
  const [stake, setStake] = useState("10");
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
              <ul className="space-y-2">
                {picks.map((p) => {
                  const im = byAddress.get(p.market);
                  const leg = legs.find((l) => l.market === p.market);
                  return (
                    <li key={p.market} className="flex items-center gap-3 rounded-2xl bg-white/5 px-3 py-2.5">
                      <span className="size-2.5 shrink-0 rounded-full" style={{ background: im?.accent ?? "#888" }} />
                      <Link href={`/markets/${p.market}`} className="min-w-0 flex-1 truncate text-[14px] font-medium hover:underline">
                        {im?.title ?? "Market not found"}
                      </Link>
                      <button onClick={() => toggle({ market: p.market, side: p.side === "yes" ? "no" : "yes" })} title="Switch side" className="cursor-pointer">
                        <SideBadge side={p.side} />
                      </button>
                      <span className="num w-12 text-right text-[13px] text-white/70">{leg ? pct(leg.entry) : "—"}</span>
                      <button onClick={() => remove(p.market)} aria-label="Remove leg" className="cursor-pointer px-1 text-white/45 hover:text-white">
                        ×
                      </button>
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
