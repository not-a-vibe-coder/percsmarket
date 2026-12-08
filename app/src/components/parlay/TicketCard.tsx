"use client";

import { useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { cashOutValue, type LegInput } from "@percsmarket/sdk";
import { useChain } from "@/lib/chain/ChainProvider";
import type { TicketView } from "@/lib/chain/decode";
import { pct, usd } from "@/lib/format";
import type { IndexedMarket } from "@/lib/useMarketIndex";
import { Blocked, Button, SideBadge } from "@/components/app/ui";

const LEG_DOT = { open: "bg-white/40", won: "bg-yes", lost: "bg-no", void: "bg-amber" } as const;
const STATUS = { open: "Live", won: "Won", lost: "Lost", cashedOut: "Cashed out", claimed: "Claimed" } as const;

/** One parlay ticket: legs, live cash-out value, and its actions (cash out, claim, pledge). */
export function TicketCard({ t, index }: { t: TicketView; index: Map<string, IndexedMarket> }) {
  const { client, owner, risk, send } = useChain();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const legs: LegInput[] = t.legs.map((l) => ({ ...l, mark: index.get(l.market)?.m.mark ?? l.entry }));
  const cash = t.status === "open" ? cashOutValue(t.stake, legs, risk) : 0n;
  const pledged = !!t.pledgedTo;
  const ticket = new PublicKey(t.address);

  const run = async (key: string, label: string, build: () => Promise<import("@solana/web3.js").TransactionInstruction[]>) => {
    setErr(null);
    setBusy(key);
    try {
      await send(await build(), label);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const tone = t.status === "won" || t.status === "claimed" ? "border-yes/40" : t.status === "lost" ? "border-no/30 opacity-70" : "border-white/12";

  return (
    <div className={`rounded-[20px] border bg-white/[.04] p-4 ${tone}`}>
      <div className="flex items-center justify-between text-[11px] font-semibold tracking-[0.12em] text-white/55 uppercase">
        <span>
          {t.legs.length}-leg parlay · {STATUS[t.status]}
        </span>
        {pledged && <span className="rounded-full bg-violet/25 px-2 py-0.5 text-violet normal-case">pledged as collateral</span>}
      </div>
      <ul className="mt-3 space-y-1.5">
        {t.legs.map((l, i) => {
          const im = index.get(l.market);
          return (
            <li key={i} className="flex items-center gap-2 text-[13px]">
              <span className={`size-2 shrink-0 rounded-full ${LEG_DOT[l.state]}`} title={l.state} />
              <span className="min-w-0 flex-1 truncate text-white/85">{im?.title ?? l.market.slice(0, 8)}</span>
              <SideBadge side={l.side} />
              <span className="num w-10 text-right text-white/55">{pct(l.entry)}</span>
            </li>
          );
        })}
      </ul>
      <div className="num mt-3 grid grid-cols-3 gap-2 text-[12px] text-white/55">
        <div>
          Stake
          <div className="text-[14px] font-semibold text-white">{usd(t.stake)}</div>
        </div>
        <div>
          Pays
          <div className="text-[14px] font-semibold text-white">{usd(t.potentialPayout)}</div>
        </div>
        <div className="text-right">
          Cash out
          <div className={`text-[14px] font-semibold ${cash >= t.stake ? "text-yes" : "text-white"}`}>{t.status === "open" ? usd(cash) : "—"}</div>
        </div>
      </div>
      {owner && (
        <div className="mt-3 flex flex-wrap gap-2">
          {t.status === "open" && !pledged && (
            <>
              <Button size="sm" busy={busy === "cash"} onClick={() => run("cash", "Cash out parlay", () => client.cashOutParlay(owner, ticket, (cash * 97n) / 100n))}>
                Cash out {usd(cash)}
              </Button>
              <Button size="sm" tone="ghost" busy={busy === "pledge"} onClick={() => run("pledge", "Pledge ticket as collateral", () => client.pledgeParlay(owner, ticket))}>
                Pledge
              </Button>
            </>
          )}
          {t.status === "open" && pledged && (
            <Button size="sm" tone="ghost" busy={busy === "unpledge"} onClick={() => run("unpledge", "Unpledge ticket", () => client.unpledgeParlay(owner, ticket))}>
              Unpledge
            </Button>
          )}
          {t.status === "won" && (
            <Button size="sm" tone="yes" busy={busy === "claim"} onClick={() => run("claim", "Claim parlay", () => client.claimParlay(owner, ticket))}>
              Claim {usd(t.potentialPayout)}
            </Button>
          )}
        </div>
      )}
      {err && (
        <div className="mt-3">
          <Blocked>{err}</Blocked>
        </div>
      )}
    </div>
  );
}
