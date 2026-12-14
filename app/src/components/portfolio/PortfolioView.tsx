"use client";

/** Portfolio dashboard on the 12-column bento: balances, margin health, collateral mix, then holdings by tab beside the margin account. */
import Link from "next/link";
import { useEffect, useState } from "react";
import { CalendarDays, HeartPulse, Landmark, ShieldCheck, Wallet } from "lucide-react";
import { PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { PRICE_SCALE, USDC_UNIT, notional, pnl, sidePrice, toNumber } from "@percsmarket/sdk";
import { useChain } from "@/lib/chain/ChainProvider";
import { usePortfolio, useWalletBalances } from "@/lib/chain/hooks";
import { parseUsd, pct, usd } from "@/lib/format";
import { useMarketIndex } from "@/lib/useMarketIndex";
import { AmountInput, Blocked, Button, Empty, SideBadge, Skeleton, Tabs } from "@/components/app/ui";
import { Bento, Card, CardLink, Cell, Chip, PageHead, Progress, Ring, SegBar, StatTile } from "@/components/app/grid";
import { FaucetButton } from "@/components/app/FaucetButton";
import { TicketCard } from "@/components/parlay/TicketCard";
import { CollateralStack } from "./CollateralStack";
import { useHealth } from "./useHealth";

const units = (x: bigint) => toNumber(x, USDC_UNIT).toLocaleString("en-US", { maximumFractionDigits: 2 });
const STATE = {
  healthy: { label: "Healthy", tone: "yes" },
  "over-levered": { label: "Over-levered", tone: "amber" },
  liquidatable: { label: "Liquidatable", tone: "no" },
} as const;
type Tab = "positions" | "shares" | "pledged" | "tickets";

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
  const [tab, setTab] = useState<Tab>("positions");
  // /portfolio#tickets (from the Parlay page) opens the Tickets tab
  useEffect(() => {
    if (window.location.hash === "#tickets") setTab("tickets");
  }, []);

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
  const positions = portfolio.data?.positions ?? [];
  const pledgedTokens = health?.layers.filter((l) => l.kind === "token") ?? [];
  const tickets = portfolio.data?.tickets ?? [];
  const state = health ? STATE[health.state] : null;
  const usage = health && health.health.imReq > 0n ? (health.health.imReq * PRICE_SCALE) / (health.health.equity > 0n ? health.health.equity : 1n) : 0n;
  const sumKind = (k: "usdc" | "token" | "parlay") => (health?.layers ?? []).filter((l) => l.kind === k).reduce((s, l) => s + l.counted, 0n);
  const haircuts = (health?.layers ?? []).reduce((s, l) => s + (l.raw - l.counted), 0n);
  const today = new Date().toLocaleDateString("en-US", { month: "short", day: "numeric" });

  return (
    <div>
      <PageHead
        chips={
          <>
            <Chip icon={CalendarDays}>{today}</Chip>
            <Chip icon={HeartPulse} value={state?.label ?? "No account"} tone={state?.tone}>
              Margin health
            </Chip>
          </>
        }
        title="Portfolio"
        sub="One margin account backs every leveraged position. Pledge shares and parlay tickets to borrow against them."
        right={wallet < 10_000_000n ? <FaucetButton /> : undefined}
      />
      {err && (
        <div className="mb-4">
          <Blocked>{err}</Blocked>
        </div>
      )}

      <Bento>
        <StatTile span={{ base: 2, md: 3, lg: 3 }} icon={Wallet} label="Wallet USDC" value={usd(wallet)} />
        <StatTile span={{ base: 2, md: 3, lg: 3 }} icon={Landmark} label="Margin USDC" value={usd(margin?.usdc ?? 0n)} />
        <StatTile
          span={{ base: 4, md: 2, lg: 3 }}
          icon={ShieldCheck}
          label="Equity"
          value={usd(health?.health.equity ?? 0n)}
          badge={state?.label}
          badgeTone={state?.tone === "yes" ? "yes" : state?.tone === "no" ? "no" : "amber"}
          hint="Collateral after haircuts, plus unrealised PnL, minus fees and debt"
        />

        <Card span={{ base: 4, md: 8, lg: 3, rows: 2 }} title="Margin usage" action={<CardLink href="#margin">Manage</CardLink>}>
          {!health ? (
            <p className="text-[13px] text-white/55">No margin account yet. Your first deposit or leveraged trade opens one.</p>
          ) : (
            <div className="flex flex-1 flex-col">
              <div className="flex items-center gap-4">
                <Ring value={Math.min(1, toNumber(usage))} size={88} color={health.state === "healthy" ? "#4ade80" : health.state === "over-levered" ? "#f59e0b" : "#fb7185"} label={<span className="text-[15px]">{pct(usage)}</span>} />
                <p className="text-[13px] leading-snug text-white/60">Initial margin as a share of equity. Above 100% you can&apos;t open more; below maintenance you can be liquidated.</p>
              </div>
              <dl className="num mt-5 grid gap-2 text-[13px]">
                {[
                  ["Initial margin", usd(health.health.imReq)],
                  ["Maintenance", usd(health.health.mmReq)],
                  ["Collateral counted", usd(health.health.collateral)],
                  ["Haircuts", haircuts > 0n ? `−${usd(haircuts)}` : usd(0n)],
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-3 border-b border-white/8 pb-2 last:border-0">
                    <dt className="text-white/55">{k}</dt>
                    <dd className="text-white">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
        </Card>

        <Card span={{ base: 4, md: 8, lg: 9 }} title="Collateral mix" action={<span className="num text-[13px] text-white/55">{usd(health?.health.collateral ?? 0n)} counted</span>}>
          {health && health.health.collateral > 0n ? (
            <SegBar
              parts={[
                { label: "USDC", value: toNumber(sumKind("usdc"), USDC_UNIT), text: usd(sumKind("usdc"), 0), color: "linear-gradient(90deg,#22d3ee,#0891b2)" },
                { label: "Pledged shares (after haircut)", value: toNumber(sumKind("token"), USDC_UNIT), text: usd(sumKind("token"), 0), color: "linear-gradient(90deg,#ec4899,#be185d)" },
                { label: "Parlay tickets (after haircut)", value: toNumber(sumKind("parlay"), USDC_UNIT), text: usd(sumKind("parlay"), 0), color: "linear-gradient(90deg,#f59e0b,#ea580c)" },
              ]}
            />
          ) : (
            <p className="text-[13px] text-white/55">Nothing counted as collateral yet. Deposit USDC, or pledge YES/NO shares and parlay tickets from the tabs below.</p>
          )}
        </Card>

        <Cell span={{ base: 4, md: 8, lg: 12 }} className="pt-2">
          <Tabs<Tab>
            value={tab}
            onChange={setTab}
            items={[
              { id: "positions", label: `Positions ${positions.length}` },
              { id: "shares", label: `Shares ${holdings.length}` },
              { id: "pledged", label: `Pledged ${pledgedTokens.length}` },
              { id: "tickets", label: `Tickets ${tickets.length}` },
            ]}
            className="w-full sm:w-auto sm:max-w-[520px]"
          />
        </Cell>

        <Card
          span={{ base: 4, md: 8, lg: 7 }}
          id="tickets"
          title={{ positions: "Leveraged positions", shares: "Shares in your wallet", pledged: "Pledged shares", tickets: "Parlay tickets" }[tab]}
          action={tab === "tickets" ? <CardLink href="/parlay">New parlay →</CardLink> : tab === "positions" ? <CardLink href="/markets">Find a market →</CardLink> : undefined}
        >
          {tab === "positions" &&
            (positions.length === 0 ? (
              <Empty title="No open positions" body="Open one from any market's Leverage tab." cta={{ href: "/markets", label: "Find a market" }} />
            ) : (
              <ul className="grid gap-3">
                {positions.map((p) => {
                  const im = byAddress.get(p.market);
                  const mk = im ? sidePrice(p.side, im.m.mark) : p.entry;
                  const u = pnl(p.shares, mk, p.entry);
                  return (
                    <li key={p.address} className="rounded-[18px] bg-white/[.05] p-4">
                      <div className="flex items-center justify-between gap-3">
                        <SideBadge side={p.side} />
                        <span className={`num text-[14px] font-semibold ${u >= 0n ? "text-yes" : "text-no"}`}>
                          {u >= 0n ? "+" : ""}
                          {usd(u)}
                        </span>
                      </div>
                      <Link href={`/markets/${p.market}`} className="mt-2 block truncate text-[15px] font-medium hover:underline">
                        {im?.title ?? p.market}
                      </Link>
                      <div className="num mt-3 mb-1.5 flex justify-between text-[12px] text-white/55">
                        <span>
                          {pct(p.entry, 1)} → {pct(mk, 1)}
                        </span>
                        <span>{usd(notional(p.shares, mk))} exposure</span>
                      </div>
                      <Progress value={toNumber(mk)} color={p.side === "yes" ? "#4ade80" : "#fb7185"} />
                      <div className="mt-3 flex justify-end">
                        <Button size="sm" tone="ghost" busy={busy === p.address} onClick={() => run(p.address, "Close position", () => client.closePosition(owner, new PublicKey(p.address)))}>
                          Close
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ))}

          {tab === "shares" &&
            (holdings.length === 0 ? (
              <p className="text-[14px] text-white/50">No YES/NO shares held. Buy some on any market, then pledge them here to borrow against them.</p>
            ) : (
              <ul className="grid gap-2">
                {holdings.map(({ im, side, amount }) => (
                  <li key={`${im.m.address}:${side}`} className="flex items-center gap-3 rounded-[18px] bg-white/[.05] px-4 py-3">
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
                  </li>
                ))}
              </ul>
            ))}

          {tab === "pledged" &&
            (pledgedTokens.length === 0 ? (
              <p className="text-[14px] text-white/50">Nothing pledged. Pledged shares count toward your collateral after a haircut that grows near 50% and near expiry.</p>
            ) : (
              <ul className="grid gap-2">
                {pledgedTokens.map((l) => (
                  <li key={l.key} className="rounded-[18px] bg-white/[.05] px-4 py-3">
                    <div className="flex items-center gap-3">
                      <SideBadge side={l.side!} />
                      <span className="min-w-0 flex-1 truncate text-[14px]">{l.label}</span>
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
                    <div className="num mt-2 mb-1.5 flex justify-between text-[12px] text-white/55">
                      <span>{units(l.amount ?? 0n)} shares</span>
                      <span>
                        counts {usd(l.counted)} of {usd(l.raw)}
                      </span>
                    </div>
                    <Progress value={l.raw > 0n ? Number(l.counted) / Number(l.raw) : 0} color={l.accent} />
                  </li>
                ))}
              </ul>
            ))}

          {tab === "tickets" &&
            (tickets.length === 0 ? (
              <Empty title="No tickets yet" body="Stack 2–5 legs on the Parlay page." cta={{ href: "/parlay", label: "Build a parlay" }} />
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {tickets.map((t) => (
                  <TicketCard key={t.address} t={t} index={byAddress} />
                ))}
              </div>
            ))}
        </Card>

        <Cell span={{ base: 4, md: 8, lg: 5 }} className="grid content-start gap-4">
          <Card title="Margin account" id="margin">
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
          </Card>

          <Card title="Collateral stack">
            {health ? (
              <CollateralStack layers={health.layers} health={health.health} state={health.state} />
            ) : (
              <Empty title="No margin account yet" body="Deposit USDC to open one. It's created automatically with your first deposit or leveraged trade." />
            )}
          </Card>
        </Cell>
      </Bento>
    </div>
  );
}
