"use client";

import { useState } from "react";
import { PRICE_SCALE, USDC_UNIT, toNumber } from "@percsmarket/sdk";
import { pda } from "@percsmarket/sdk/pda";
import { useChain } from "@/lib/chain/ChainProvider";
import { useNow, usePoll, useWalletBalances } from "@/lib/chain/hooks";
import { parseUsd, timeLeft, usd } from "@/lib/format";
import { AmountInput, Blocked, Button, Panel, Skeleton, Stat, Tabs } from "@/components/app/ui";

const big = (v: { toString(): string } | undefined) => BigInt(v?.toString() ?? "0");

/**
 * The liquidity vault takes the other side of leveraged trades and parlays.
 * NAV = vault USDC; withdrawals use the free part (NAV − reserved parlay payouts)
 * after a cooldown, exactly as vault_withdraw computes it.
 */
export function VaultView() {
  const { client, connection, owner, risk, send } = useChain();
  const now = useNow();
  const balances = useWalletBalances();
  const [tab, setTab] = useState<"deposit" | "withdraw">("deposit");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const state = usePoll(
    async () => {
      const [vault, bal, lp] = await Promise.all([
        client.vault(),
        connection.getTokenAccountBalance(pda.vaultUsdc()),
        owner ? client.vaultLp(owner) : Promise.resolve(null),
      ]);
      const nav = BigInt(bal.value.amount);
      const totalShares = big(vault?.totalShares);
      const reserved = big(vault?.reservedPayouts);
      return { nav, totalShares, reserved, free: nav > reserved ? nav - reserved : 0n, lpShares: big(lp?.shares), requestedAt: Number(lp?.withdrawRequestedAt ?? 0) };
    },
    [client, connection, owner?.toBase58()],
    15_000,
  );

  const s = state.data;
  const wallet = balances.data?.usdc ?? 0n;
  const value = parseUsd(amount);
  const sharePrice = s && s.totalShares > 0n ? (s.nav * PRICE_SCALE) / s.totalShares : PRICE_SCALE;
  const myValue = s && s.totalShares > 0n ? (s.lpShares * s.free) / s.totalShares : 0n;
  const cooldown = Number(risk.vaultWithdrawCooldown);
  const readyAt = s && s.requestedAt > 0 ? s.requestedAt + cooldown : 0;
  const ready = readyAt > 0 && now >= readyAt;
  // withdraw input is in USDC; convert to shares at the free-asset rate
  const sharesFor = (usdc: bigint) => (s && s.free > 0n ? (usdc * s.totalShares) / s.free : 0n);

  const run = async (label: string, build: () => Promise<import("@solana/web3.js").TransactionInstruction[]>) => {
    setErr(null);
    setBusy(true);
    try {
      await send(await build(), label);
      setAmount("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  let blocked: string | undefined;
  if (!owner) blocked = "Connect your wallet to provide liquidity.";
  else if (tab === "deposit" && value && value > wallet) blocked = `You have ${usd(wallet)} in your wallet.`;
  else if (tab === "withdraw" && value && value > myValue) blocked = `Your share is worth ${usd(myValue)}.`;

  return (
    <div>
      <h1 className="text-[clamp(28px,4vw,44px)] font-bold tracking-tight">Liquidity vault</h1>
      <p className="mt-1 max-w-2xl text-[15px] text-white/60">
        LPs are the counterparty to leveraged positions and parlays, and earn their spreads, borrow fees and the parlay edge. Open interest is capped per market and payouts per ticket.
      </p>

      {!s ? (
        <Skeleton className="mt-6 h-64" />
      ) : (
        <div className="mt-6 grid gap-5 lg:grid-cols-[1fr_400px]">
          <div className="space-y-5">
            <div className="glass grid grid-cols-2 gap-4 rounded-[24px] p-5 sm:grid-cols-4">
              <Stat label="Vault NAV" value={usd(s.nav, 0)} />
              <Stat label="Reserved payouts" value={usd(s.reserved, 0)} />
              <Stat label="Share price" value={`$${toNumber(sharePrice).toFixed(4)}`} />
              <Stat label="Your position" value={usd(myValue)} tone={myValue > 0n ? "yes" : undefined} />
            </div>
            <Panel title="How withdrawals work">
              <ol className="list-decimal space-y-1.5 pl-5 text-[14px] text-white/65">
                <li>Request a withdrawal. This starts a {timeLeft(cooldown)} cooldown so LPs can&apos;t run ahead of open bets.</li>
                <li>After the cooldown, withdraw any amount up to your share of the free assets (NAV minus payouts reserved for live parlays).</li>
                <li>Withdrawing resets the request; request again for the next one.</li>
              </ol>
            </Panel>
          </div>

          <aside className="lg:sticky lg:top-24 lg:self-start">
          <div className="glass rounded-[26px] p-5">
            <Tabs value={tab} onChange={(v) => (setTab(v), setAmount(""))} items={[{ id: "deposit", label: "Deposit" }, { id: "withdraw", label: "Withdraw" }]} />
            {tab === "withdraw" && s.lpShares > 0n && !ready && (
              <div className="mt-4 rounded-2xl bg-black/25 p-4 text-[14px]">
                {readyAt ? (
                  <p className="num text-white/70">Cooldown: {timeLeft(readyAt - now)} left.</p>
                ) : (
                  <>
                    <p className="text-white/70">Start the {timeLeft(cooldown)} cooldown first.</p>
                    <Button className="mt-3 w-full" tone="ghost" busy={busy} onClick={() => run("Request vault withdrawal", () => client.vaultRequestWithdraw(owner!))}>
                      Request withdrawal
                    </Button>
                  </>
                )}
              </div>
            )}
            <div className="mt-4">
              <AmountInput
                label={tab === "deposit" ? "Deposit" : "Withdraw"}
                value={amount}
                onChange={setAmount}
                invalid={!!blocked && !!value}
                hint={owner && <span className="num">{tab === "deposit" ? `Wallet ${usd(wallet)}` : `Yours ${usd(myValue)}`}</span>}
                max={owner ? () => setAmount(toNumber(tab === "deposit" ? wallet : myValue, USDC_UNIT).toString()) : undefined}
              />
            </div>
            {blocked && <div className="mt-3"><Blocked>{blocked}</Blocked></div>}
            {err && <div className="mt-3"><Blocked>{err}</Blocked></div>}
            <Button
              className="mt-4 w-full"
              busy={busy}
              disabled={!owner || !value || !!blocked || (tab === "withdraw" && (!ready || s.lpShares === 0n))}
              onClick={() =>
                tab === "deposit"
                  ? run("Deposit to vault", () => client.vaultDeposit(owner!, value!))
                  : run("Withdraw from vault", () => {
                      const shares = value! >= myValue ? s.lpShares : sharesFor(value!);
                      return client.vaultWithdraw(owner!, shares > s.lpShares ? s.lpShares : shares);
                    })
              }
            >
              {tab === "deposit" ? "Deposit" : ready ? "Withdraw" : "Withdraw (after cooldown)"}
            </Button>
          </div>
          </aside>
        </div>
      )}
    </div>
  );
}
