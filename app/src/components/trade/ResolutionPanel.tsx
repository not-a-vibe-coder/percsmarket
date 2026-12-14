"use client";

import { useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { USDC_UNIT, toNumber } from "@percsmarket/sdk";
import { useChain } from "@/lib/chain/ChainProvider";
import type { MarketView, Outcome } from "@/lib/chain/decode";
import { useNow, useWalletBalances } from "@/lib/chain/hooks";
import { timeLeft, usd } from "@/lib/format";
import { Blocked, Button, Panel } from "@/components/app/ui";
import type { CgReference } from "@percsmarket/sdk";
import { ResolutionEvidence, useResolutionEvidence } from "./ResolutionEvidence";

/** Everything after expiry: propose → dispute window → finalize, or Pyth auto-resolve; then redeem. */
export function ResolutionPanel({ m, reference = null }: { m: MarketView; reference?: CgReference | null }) {
  const { client, owner, risk, send } = useChain();
  const now = useNow();
  const balances = useWalletBalances();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const market = new PublicKey(m.address);
  const isCreator = owner?.toBase58() === m.creator;
  const expired = now >= m.expiry;
  const yes = balances.data?.byMint.get(m.yesMint) ?? 0n;
  const no = balances.data?.byMint.get(m.noMint) ?? 0n;
  const ev = useResolutionEvidence(reference, m.expiry, expired && m.status !== "resolved");
  const suggested = ev?.state === "ok" ? ev.outcome : null;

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

  if (!expired && m.status === "trading") {
    return (
      <Panel title="Resolution">
        <p className="text-[14px] text-white/65">
          {m.kind === "feed"
            ? "Resolves automatically from the Pyth price at expiry. Anyone can trigger it; our keeper does it within seconds."
            : `The creator proposes the outcome after expiry, then there's a ${timeLeft(Number(risk.disputeWindow))} window where anyone can dispute by posting a ${usd(risk.disputeBond, 0)} bond.`}
        </p>
        <p className="num mt-3 text-[13px] text-white/45">Expires in {timeLeft(m.expiry - now)}</p>
      </Panel>
    );
  }

  const proposeDeadline = m.expiry + Number(risk.proposeWindow);
  const disputeEnds = m.proposedAt + Number(risk.disputeWindow);

  return (
    <Panel title="Resolution">
      {m.status === "resolved" ? (
        <div>
          <p className="text-[15px]">
            Resolved{" "}
            <b className={m.outcome === "yes" ? "text-yes" : m.outcome === "no" ? "text-no" : "text-amber"}>{m.outcome?.toUpperCase()}</b>
            {m.outcome === "invalid" && <span className="text-white/60"> — every share redeems for 50¢.</span>}
          </p>
          {owner && (yes > 0n || no > 0n) ? (
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <span className="num text-[13px] text-white/65">
                You hold {toNumber(yes, USDC_UNIT).toFixed(2)} YES · {toNumber(no, USDC_UNIT).toFixed(2)} NO
              </span>
              <Button busy={busy === "redeem"} onClick={() => run("redeem", "Redeem winnings", () => client.redeem(owner, market, yes, no))}>
                Redeem
              </Button>
            </div>
          ) : (
            owner && <p className="mt-3 text-[13px] text-white/50">Nothing to redeem in this wallet.</p>
          )}
        </div>
      ) : m.kind === "feed" ? (
        <p className="text-[14px] text-white/70">
          Waiting for the Pyth price at expiry. The keeper resolves this automatically{now > proposeDeadline ? "; if the oracle never published a valid price it settles as Invalid." : "."}
        </p>
      ) : m.status === "proposed" ? (
        <div className="space-y-3">
          {reference && ev && <ResolutionEvidence ev={ev} reference={reference} proposed={m.outcome} />}
          <p className="text-[14px]">
            Creator proposed <b className={m.outcome === "yes" ? "text-yes" : m.outcome === "no" ? "text-no" : "text-amber"}>{m.outcome?.toUpperCase()}</b>.
          </p>
          {now < disputeEnds ? (
            <>
              <p className="num text-[13px] text-white/60">Dispute window closes in {timeLeft(disputeEnds - now)}.</p>
              {owner && !isCreator && (
                <Button tone="danger" busy={busy === "dispute"} onClick={() => run("dispute", "Dispute outcome", () => client.disputeOutcome(owner, market))}>
                  Dispute · post {usd(risk.disputeBond, 0)} bond
                </Button>
              )}
            </>
          ) : (
            <Button busy={busy === "finalize"} disabled={!owner} onClick={() => run("finalize", "Finalize market", () => client.finalizeMarket(market))}>
              Finalize outcome
            </Button>
          )}
        </div>
      ) : m.status === "disputed" ? (
        <div>
          {reference && ev && <ResolutionEvidence ev={ev} reference={reference} />}
          <p className="text-[14px] text-white/70">Disputed. The arbiter will settle it; the side that was wrong loses its bond.</p>
        </div>
      ) : isCreator ? (
        <div>
          {reference && ev && <ResolutionEvidence ev={ev} reference={reference} />}
          <p className="mb-3 text-[14px] text-white/70">
            You created this market. Propose the outcome — you have {timeLeft(Math.max(0, proposeDeadline - now))} before it falls back to Invalid and your bond is slashed.
          </p>
          <div className="flex flex-wrap gap-2">
            {(["yes", "no", "invalid"] as Outcome[]).map((o) => (
              <Button
                key={o}
                tone={suggested && o !== suggested ? "ghost" : o === "yes" ? "yes" : o === "no" ? "no" : "ghost"}
                busy={busy === o}
                onClick={() => run(o, `Propose ${o.toUpperCase()}`, () => client.proposeOutcome(owner!, market, o))}
              >
                {o.toUpperCase()}
                {suggested === o && " · CoinGecko"}
              </Button>
            ))}
          </div>
        </div>
      ) : now > proposeDeadline ? (
        <div className="space-y-3">
          <p className="text-[14px] text-white/70">The creator never proposed. Anyone can settle it as Invalid now.</p>
          <Button busy={busy === "finalize"} disabled={!owner} onClick={() => run("finalize", "Settle as Invalid", () => client.finalizeMarket(market))}>
            Settle as Invalid
          </Button>
        </div>
      ) : (
        <div>
          {reference && ev && <ResolutionEvidence ev={ev} reference={reference} />}
          <p className="num text-[14px] text-white/70">Waiting for the creator to propose ({timeLeft(proposeDeadline - now)} left).</p>
        </div>
      )}
      {err && <div className="mt-3"><Blocked>{err}</Blocked></div>}
    </Panel>
  );
}
