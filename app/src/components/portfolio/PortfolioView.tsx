"use client";

import Link from "next/link";
import { useState } from "react";
import { PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { USDC_UNIT, notional, pnl, sidePrice, toNumber } from "@percsmarket/sdk";
import { useChain } from "@/lib/chain/ChainProvider";
import { usePortfolio, useWalletBalances } from "@/lib/chain/hooks";
import { parseUsd, pct, usd } from "@/lib/format";
import { useMarketIndex } from "@/lib/useMarketIndex";
import { AmountInput, Blocked, Button, Empty, Panel, SideBadge, Skeleton, Stat, Tabs } from "@/components/app/ui";
import { FaucetButton } from "@/components/app/FaucetButton";
import { TicketCard } from "@/components/parlay/TicketCard";
import { CollateralStack } from "./CollateralStack";
import { useHealth } from "./useHealth";

const units = (x: bigint) => toNumber(x, USDC_UNIT).toLocaleString("en-US", { maximumFractionDigits: 2 });

export function PortfolioView() {
  const { client, owner, send } = useChain();
  const portfolio = usePortfolio();
  const balances = useWalletBalances();
  const { byAddress } = useMarketIndex();
  const health = useHealth(portfolio.data, byAddress);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [flow, setFlow] = useState<"deposit" | "withdraw">("deposit");
  const [amount, setAmount] = useState("");

  if (!owner) return <Empty title="Connect your wallet" body="Your margin account, positions, pledges and parlay tickets live here." />;
  if (portfolio.loading && !portfolio.data) return <Skeleton className="h-[480px]" />;

  const margin = portfolio.data?.margin ?? null;
  const wallet = balances.data?.usdc ?? 0n;
  const value = parseUsd(amount);

  const run = async (key: string, label: string, build: () => Promise<TransactionInstruction[]>) => {
    setErr(null);
    setBusy(key);
    try {
      await send(await build(), label);
      return true;
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const moveBlocked =
    !value ? undefined : flow === "deposit" && value > wallet ? `You have ${usd(wallet)} in your wallet.` : flow === "withdraw" && value > (margin?.usdc ?? 0n) ? `Your margin account holds ${usd(margin?.usdc ?? 0n)}.` : undefined;

  const holdings = [...byAddress.values()].flatMap((im) =>
    (["yes", "no"] as const).flatMap((s) => {
      const amt = balances.data?.byMint.get(s === "yes" ? im.m.yesMint : im.m.noMint) ?? 0n;
      return amt > 0n ? [{ im, side: s, amount: amt }] : [];
    }),
  );
  const pledgedTokens = health?.layers.filter((l) => l.kind === "token") ?? [];
  const tickets = portfolio.data?.tickets ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[clamp(28px,4vw,44px)] font-bold tracking-tight">Portfolio</h1>
          <p className="mt-1 text-[15px] text-white/60">One margin account backs every leveraged position. Pledge shares and parlay tickets to borrow against them.</p>
        </div>
        {wallet < 10_000_000n && <FaucetButton />}
      </div>

      <div className="glass grid grid-cols-2 gap-4 rounded-[24px] p-5 sm:grid-cols-4">
        <Stat label="Wallet USDC" value={usd(wallet)} />
        <Stat label="Margin USDC" value={usd(margin?.usdc ?? 0n)} />
        <Stat label="Equity" value={usd(health?.health.equity ?? 0n)} tone={health?.state === "healthy" ? "yes" : health ? "warn" : undefined} />
        <Stat label="Initial margin used" value={usd(health?.health.imReq ?? 0n)} />
      </div>

      {err && <Blocked>{err}</Blocked>}

      <div className="grid gap-5 lg:grid-cols-[1fr_380px]">
        <Panel title="Collateral stack">
          {health ? (
            <CollateralStack layers={health.layers} health={health.health} state={health.state} />
          ) : (
            <Empty title="No margin account yet" body="Deposit USDC to open one. It's created automatically with your first deposit or leveraged trade." />
          )}
        </Panel>

        <Panel title="Margin account">
          <Tabs value={flow} onChange={(v) => (setFlow(v), setAmount(""))} items={[{ id: "deposit", label: "Deposit" }, { id: "withdraw", label: "Withdraw" }]} />
          <div className="mt-4">
            <AmountInput
              label={flow === "deposit" ? "From wallet" : "To wallet"}
              value={amount}
              onChange={setAmount}
              invalid={!!moveBlocked}
              hint={<span className="num">{flow === "deposit" ? `Wallet ${usd(wallet)}` : `Margin ${usd(margin?.usdc ?? 0n)}`}</span>}
              max={() => setAmount(toNumber(flow === "deposit" ? wallet : margin?.usdc ?? 0n, USDC_UNIT).toString())}
            />
          </div>
          {moveBlocked && <p className="mt-2 text-[13px] text-amber">{moveBlocked}</p>}
          <Button
            className="mt-4 w-full"
            disabled={!value || !!moveBlocked}
            busy={busy === "move"}
            onClick={async () => {
              const ok = await run("move", flow === "deposit" ? "Deposit to margin" : "Withdraw from margin", () => (flow === "deposit" ? client.deposit(owner, value!) : client.withdraw(owner, value!)));
              if (ok) setAmount("");
            }}
          >
            {flow === "deposit" ? "Deposit" : "Withdraw"}
          </Button>
          {flow === "withdraw" && <p className="mt-2 text-[12px] text-white/45">Withdrawals must leave your account above its initial margin.</p>}
        </Panel>
      </div>

      <Panel title="Leveraged positions">
        {(portfolio.data?.positions.length ?? 0) === 0 ? (
          <Empty title="No open positions" body="Open one from any market's Leverage tab." cta={{ href: "/markets", label: "Find a market" }} />
        ) : (
          <div className="space-y-2">
            {portfolio.data!.positions.map((p) => {
              const im = byAddress.get(p.market);
              const mk = im ? sidePrice(p.side, im.m.mark) : p.entry;
              const u = pnl(p.shares, mk, p.entry);
              return (
                <div key={p.address} className="flex flex-wrap items-center gap-3 rounded-2xl bg-white/5 px-3 py-2.5">
                  <SideBadge side={p.side} />
                  <Link href={`/markets/${p.market}`} className="min-w-0 flex-1 truncate text-[14px] font-medium hover:underline">
                    {im?.title ?? p.market}
                  </Link>
                  <span className="num text-[13px] text-white/65">
                    {usd(notional(p.shares, mk))} · {pct(p.entry, 1)} → {pct(mk, 1)}
                  </span>
                  <span className={`num w-24 text-right text-[13px] font-semibold ${u >= 0n ? "text-yes" : "text-no"}`}>
                    {u >= 0n ? "+" : ""}
                    {usd(u)}
                  </span>
                  <Button size="sm" tone="ghost" busy={busy === p.address} onClick={() => run(p.address, "Close position", () => client.closePosition(owner, new PublicKey(p.address)))}>
                    Close
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </Panel>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Shares in your wallet">
          {holdings.length === 0 ? (
            <p className="text-[14px] text-white/50">No YES/NO shares held. Buy some on any market, then pledge them here to borrow against them.</p>
          ) : (
            <div className="space-y-2">
              {holdings.map(({ im, side, amount }) => (
                <div key={`${im.m.address}:${side}`} className="flex items-center gap-3 rounded-2xl bg-white/5 px-3 py-2.5">
                  <SideBadge side={side} />
                  <Link href={`/markets/${im.m.address}`} className="min-w-0 flex-1 truncate text-[14px] hover:underline">
                    {im.title}
                  </Link>
                  <span className="num text-[13px] text-white/65">{units(amount)}</span>
                  <Button
                    size="sm"
                    tone="ghost"
                    busy={busy === `pledge:${im.m.address}:${side}`}
                    onClick={() => run(`pledge:${im.m.address}:${side}`, `Pledge ${side.toUpperCase()} shares`, () => client.pledgeTokens(owner, new PublicKey(im.m.address), side, amount))}
                  >
                    Pledge
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel title="Pledged shares">
          {pledgedTokens.length === 0 ? (
            <p className="text-[14px] text-white/50">Nothing pledged. Pledged shares count toward your collateral after a haircut that grows near 50% and near expiry.</p>
          ) : (
            <div className="space-y-2">
              {pledgedTokens.map((l) => (
                <div key={l.key} className="flex items-center gap-3 rounded-2xl bg-white/5 px-3 py-2.5">
                  <SideBadge side={l.side!} />
                  <span className="min-w-0 flex-1 truncate text-[14px]">{l.label}</span>
                  <span className="num text-[13px] text-white/65">
                    {units(l.amount ?? 0n)} · counts {usd(l.counted)}
                  </span>
                  <Button
                    size="sm"
                    tone="ghost"
                    busy={busy === `unpledge:${l.key}`}
                    disabled={!l.amount}
                    onClick={() => run(`unpledge:${l.key}`, `Unpledge ${l.side!.toUpperCase()} shares`, () => client.unpledgeTokens(owner, new PublicKey(l.market!), l.side!, l.amount!))}
                  >
                    Unpledge
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      <section id="tickets">
        <Panel title="Parlay tickets" action={<Link href="/parlay" className="text-[13px] text-white/55 hover:text-white">New parlay →</Link>}>
          {tickets.length === 0 ? (
            <Empty title="No tickets yet" body="Stack 2–5 legs on the Parlay page." cta={{ href: "/parlay", label: "Build a parlay" }} />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {tickets.map((t) => (
                <TicketCard key={t.address} t={t} index={byAddress} />
              ))}
            </div>
          )}
        </Panel>
      </section>
    </div>
  );
}
