"use client";

import { useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { USDC_UNIT, notional, pnl, sidePrice, toNumber } from "@percsmarket/sdk";
import { useChain } from "@/lib/chain/ChainProvider";
import type { MarketView } from "@/lib/chain/decode";
import { usePortfolio, useWalletBalances } from "@/lib/chain/hooks";
import { pct, usd } from "@/lib/format";
import { Blocked, Button, Panel, SideBadge } from "@/components/app/ui";

/** The connected wallet's shares and leveraged positions in one market. */
export function YourStake({ m }: { m: MarketView }) {
  const { client, owner, send } = useChain();
  const balances = useWalletBalances();
  const portfolio = usePortfolio();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  if (!owner) return null;

  const yes = balances.data?.byMint.get(m.yesMint) ?? 0n;
  const no = balances.data?.byMint.get(m.noMint) ?? 0n;
  const positions = (portfolio.data?.positions ?? []).filter((p) => p.market === m.address);
  if (yes === 0n && no === 0n && positions.length === 0) return null;

  const close = async (address: string) => {
    setErr(null);
    setBusy(address);
    try {
      await send(await client.closePosition(owner, new PublicKey(address)), "Close position");
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Panel title="Your stake">
      <div className="space-y-2">
        {([["yes", yes], ["no", no]] as const)
          .filter(([, v]) => v > 0n)
          .map(([s, v]) => (
            <div key={s} className="flex items-center gap-3 rounded-2xl bg-white/5 px-3 py-2.5">
              <SideBadge side={s} />
              <span className="num text-[14px]">{toNumber(v, USDC_UNIT).toFixed(2)} shares</span>
              <span className="num ml-auto text-[13px] text-white/60">worth ~{usd((v * sidePrice(s, m.spot)) / 1_000_000n)}</span>
            </div>
          ))}
        {positions.map((p) => {
          const mk = sidePrice(p.side, m.mark);
          const value = notional(p.shares, mk);
          const u = pnl(p.shares, mk, p.entry);
          return (
            <div key={p.address} className="flex flex-wrap items-center gap-3 rounded-2xl bg-white/5 px-3 py-2.5">
              <SideBadge side={p.side} />
              <span className="text-[13px] font-semibold">Leveraged</span>
              <span className="num text-[13px] text-white/65">
                {usd(value)} @ {pct(p.entry, 1)} → {pct(mk, 1)}
              </span>
              <span className={`num text-[13px] font-semibold ${u >= 0n ? "text-yes" : "text-no"}`}>
                {u >= 0n ? "+" : ""}
                {usd(u)}
              </span>
              <Button size="sm" tone="ghost" className="ml-auto" busy={busy === p.address} onClick={() => close(p.address)}>
                Close
              </Button>
            </div>
          );
        })}
      </div>
      {err && (
        <div className="mt-3">
          <Blocked>{err}</Blocked>
        </div>
      )}
    </Panel>
  );
}
