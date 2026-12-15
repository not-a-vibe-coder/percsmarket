"use client";

import { PageHead } from "@/components/app/grid";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { QUESTION_CATEGORIES, QUESTION_LIMITS, USDC_UNIT, toNumber, validateQuestion, type QuestionCategory, type QuestionMeta } from "@percsmarket/sdk";
import type { CmpName } from "@percsmarket/sdk/client";
import { correlationTag, openingPrice, tradeToPrice } from "@percsmarket/sdk/model";
import type { PublicKey, TransactionInstruction } from "@solana/web3.js";
import { fitsOneTx, packSteps, stepLabel, type TxGroup } from "@/lib/chain/txSize";
import { requestCreatorPass } from "@/lib/creatorPass";
import { ENV } from "@/lib/env";
import { pda } from "@percsmarket/sdk/pda";
import type { Prefill } from "@/lib/coingecko/prefill";
import { api } from "@/lib/api";
import { useChain } from "@/lib/chain/ChainProvider";
import { useHumanPass, useWalletBalances } from "@/lib/chain/hooks";
import { parseUsd, pct, usd } from "@/lib/format";
import { FEEDS } from "@/lib/markets";
import { AmountInput, Blocked, Button, Empty, Panel, Skeleton, Tabs } from "@/components/app/ui";
import { LongTailFields, type LongTailDraft } from "./LongTailFields";
import { RiskCard } from "@/components/trade/RiskCard";
import { TrendingStrip } from "@/components/app/TrendingStrip";
import { CreatorPass } from "./CreatorPass";
import dynamic from "next/dynamic";

// World ID flow only loads when NEXT_PUBLIC_WORLD_ID_PASS=1
const WorldIdVerify = dynamic(() => import("./WorldIdVerify").then((m) => m.WorldIdVerify), { ssr: false });

type Kind = "feed" | "longtail" | "creator";
const CMP_LABEL: Record<CmpName, string> = { gt: "above", gte: "at or above", lt: "below", lte: "at or below" };

/** datetime-local value for now + `minutes`, in the browser's timezone. */
function localIn(minutes: number) {
  const d = new Date(Date.now() + minutes * 60_000);
  d.setSeconds(0, 0);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function CreateMarket({ prefill = null }: { prefill?: Prefill | null }) {
  const router = useRouter();
  const { client, owner, risk, send } = useChain();
  const pass = useHumanPass();
  const balances = useWalletBalances();
  const [kind, setKind] = useState<Kind>(prefill ? "longtail" : "feed");
  const [feed, setFeed] = useState<(typeof FEEDS)[number]["id"]>(FEEDS[0].id);
  const [cmp, setCmp] = useState<CmpName>("gt");
  const [strike, setStrike] = useState("");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<QuestionCategory>("crypto");
  const [description, setDescription] = useState("");
  const [source, setSource] = useState("");
  const [expiry, setExpiry] = useState(() => localIn(60 * (prefill?.hours ?? 24)));
  const [seed, setSeed] = useState(() => toNumber(risk.minSeedLiquidity, USDC_UNIT).toString());
  const [longTail, setLongTail] = useState<LongTailDraft>({ question: null, blocked: "Search for a token and pick one.", insight: null });
  const onLongTail = useCallback((d: LongTailDraft) => setLongTail(d), []);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);

  const f = FEEDS.find((x) => x.id === feed)!;
  const expiryTs = Math.floor(new Date(expiry).getTime() / 1000);
  const seedValue = parseUsd(seed);
  const strikeNum = Number(strike);
  const wallet = balances.data?.usdc ?? 0n;
  // Opening odds: for CoinGecko markets, a first trade moves the pool from 50% to the model's odds (clamped 5–95%).
  const opening = useMemo(() => {
    if (kind !== "longtail" || !longTail.question || !seedValue) return null;
    if (longTail.modelYes === null || longTail.modelYes === undefined) return { target: null, trade: null };
    const target = openingPrice(longTail.modelYes);
    return { target, trade: tradeToPrice({ rYes: seedValue, rNo: seedValue }, target, risk.ammFeeBps) };
  }, [kind, longTail.question, longTail.modelYes, seedValue, risk.ammFeeBps]);
  const openingCost = opening?.trade?.usdcIn ?? 0n;
  const cost = (seedValue ?? 0n) + risk.creatorBond + openingCost;
  const [followUp, setFollowUp] = useState<{ market: PublicKey; ixs: TransactionInstruction[] } | null>(null);

  const question: QuestionMeta = useMemo(() => {
    if (kind === "feed") {
      const when = new Date(expiryTs * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZoneName: "short" });
      if (!(strikeNum > 0)) return { title: "", category: "crypto" };
      return { title: `Will ${f.symbol} be ${CMP_LABEL[cmp]} $${strikeNum.toLocaleString("en-US")} at ${when}?`, category: "crypto", resolutionSource: `Pyth ${f.symbol} price feed` };
    }
    if (kind === "longtail") return longTail.question ?? { title: "", category: "crypto" };
    return { title: title.trim(), category, ...(description.trim() && { description: description.trim() }), ...(source.trim() && { resolutionSource: source.trim() }) };
  }, [kind, f.symbol, cmp, strikeNum, expiryTs, title, category, description, source, longTail.question]);

  let blocked: string | undefined;
  if (!owner) blocked = "Connect your wallet to create a market.";
  else if (!pass.data && ENV.worldIdPass) blocked = "Verify with World ID first: one human, one creator pass.";
  else if (pass.data && pass.data.openMarkets >= risk.maxOpenMarkets)
    blocked = `This creator pass already has ${pass.data.openMarkets} open markets (the cap is ${risk.maxOpenMarkets}). Launch another once one resolves.`;
  else if (kind === "feed" && !(strikeNum > 0)) blocked = "Enter a strike price.";
  else if (kind === "longtail" && longTail.blocked) blocked = longTail.blocked;
  else if (kind !== "feed" && validateQuestion(question).length) blocked = validateQuestion(question)[0];
  else if (!(expiryTs > Date.now() / 1000 + 15 * 60)) blocked = "Expiry must be at least 15 minutes from now.";
  else if (!seedValue || seedValue < risk.minSeedLiquidity) blocked = `Seed liquidity must be at least ${usd(risk.minSeedLiquidity, 0)}.`;
  else if (cost > wallet) blocked = `You need ${usd(cost)} (seed + ${usd(risk.creatorBond, 0)} bond${openingCost ? " + opening trade" : ""}); your wallet has ${usd(wallet)}.`;

  const submit = async () => {
    if (!owner || !seedValue || pass.loading || (!pass.data && ENV.worldIdPass)) return;
    setErr(null);
    setBusy(true);
    try {
      // No pass yet: the verifier signs a wallet-bound one, and register_human rides along with the launch.
      let humanPass = pass.data?.address;
      let passIxs: TransactionInstruction[] = [];
      if (!humanPass) {
        setProgress("Getting your creator pass…");
        const att = await requestCreatorPass(owner.toBase58());
        passIxs = await client.registerHuman(owner, att);
        humanPass = pda.humanPass(att.nullifier_hash);
      }
      setProgress("Preparing transaction…");
      const { uri } = await api.saveQuestion(question);
      const { ixs, market } = await client.createMarket(owner, {
        humanPass,
        questionUri: uri,
        expiry: expiryTs,
        seedLiquidity: seedValue,
        // CoinGecko markets: correlation_tag from the coin's category, so parlays can't stack two of a kind
        correlationTag: kind === "longtail" && longTail.group ? await correlationTag(longTail.group.key) : undefined,
        kind:
          kind === "feed"
            ? { feed: { feedId: Uint8Array.from(f.id.match(/../g)!.map((h) => parseInt(h, 16))), strike: BigInt(Math.round(strikeNum * 10 ** -f.expo)), expo: f.expo, cmp } }
            : { creator: true },
      });
      const t = opening?.trade;
      const openIxs = t ? await client.buy(owner, market, t.side, t.usdcIn, (t.fill.out * 99n) / 100n) : [];
      // as few signatures as fit: pass + market + opening odds in one transaction when possible
      const groups: TxGroup[] = [
        { name: "Creator pass", ixs: passIxs },
        { name: "Create market", ixs },
        { name: "Set opening odds", ixs: openIxs },
      ];
      const steps = packSteps(groups, (x) => fitsOneTx(owner, x));
      for (const [i, step] of steps.entries()) {
        const label = stepLabel(step, i, steps.length);
        const isOpeningOnly = step.names.length === 1 && step.names[0] === "Set opening odds";
        setProgress(steps.length > 1 ? `Step ${i + 1} of ${steps.length}: ${step.names.join(" + ")}. Approve it in your wallet.` : null);
        if (isOpeningOnly) setFollowUp({ market, ixs: openIxs });
        try {
          await send(step.ixs, label);
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          if (isOpeningOnly) setErr(`Market created, but the opening trade didn't go through: ${msg}`);
          else if (i > 0) setErr(`${steps[0]!.names.join(" + ")} went through, but ${step.names.join(" + ").toLowerCase()} failed: ${msg}`);
          else throw e;
          return;
        } finally {
          if (step.names.includes("Creator pass")) pass.reload();
        }
        if (isOpeningOnly) setFollowUp(null);
      }
      router.push(`/markets/${market.toBase58()}`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  if (!owner)
    return <Empty title="Connect your wallet" body={`Connect your wallet, post a ${usd(risk.creatorBond, 0)} bond and at least ${usd(risk.minSeedLiquidity, 0)} of seed liquidity.`} />;

  return (
    <div>
      <PageHead title="Create a market" sub={<>Connect your wallet, post a {usd(risk.creatorBond, 0)} bond (returned when it resolves honestly) and at least {usd(risk.minSeedLiquidity, 0)} of seed liquidity, earning LP fees on every trade.</>} />

      <div className="mt-6">
        <TrendingStrip />
      </div>

      <div className="mt-6 grid gap-5 lg:grid-cols-[1fr_380px]">
        <div className="space-y-5">
          <div data-tour="creator-pass">
          <Panel title="1 · Creator pass">
            {pass.loading ? (
              <Skeleton className="h-12" />
            ) : pass.data ? (
              <p className="text-[14px] text-yes">
                ✓ Creator pass active. {pass.data.openMarkets} of {risk.maxOpenMarkets} open markets on this pass.
              </p>
            ) : ENV.worldIdPass ? (
              <WorldIdVerify onVerified={pass.reload} />
            ) : (
              <CreatorPass onIssued={pass.reload} />
            )}
          </Panel>
          </div>

          <Panel title="2 · The question">
            <Tabs
              value={kind}
              onChange={setKind}
              items={[
                { id: "feed", label: "Price feed (auto-resolves)" },
                { id: "longtail", label: "Any Solana token (CoinGecko)" },
                { id: "creator", label: "Anything (you resolve)" },
              ]}
            />
            {kind === "feed" ? (
              <div className="mt-4 grid gap-4 sm:grid-cols-3">
                <label className="block text-[12px] text-white/60">
                  Asset
                  <select value={feed} onChange={(e) => setFeed(e.target.value as typeof feed)} className="mt-1.5 w-full rounded-2xl border border-white/12 bg-black/30 px-3 py-3 text-[15px] text-white">
                    {FEEDS.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.symbol}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-[12px] text-white/60">
                  Resolves YES if price is
                  <select value={cmp} onChange={(e) => setCmp(e.target.value as CmpName)} className="mt-1.5 w-full rounded-2xl border border-white/12 bg-black/30 px-3 py-3 text-[15px] text-white">
                    {(Object.keys(CMP_LABEL) as CmpName[]).map((c) => (
                      <option key={c} value={c}>
                        {CMP_LABEL[c]}
                      </option>
                    ))}
                  </select>
                </label>
                <AmountInput label="Strike" suffix="USD" value={strike} onChange={setStrike} />
              </div>
            ) : kind === "longtail" ? (
              <LongTailFields expiryTs={expiryTs} onChange={onLongTail} prefill={prefill} />
            ) : (
              <div className="mt-4 space-y-4">
                <label className="block text-[12px] text-white/60">
                  Question <span className="text-white/35">({title.length}/{QUESTION_LIMITS.title})</span>
                  <input value={title} maxLength={QUESTION_LIMITS.title} onChange={(e) => setTitle(e.target.value)} placeholder="Will the home side win the cup final?" className="mt-1.5 w-full rounded-2xl border border-white/12 bg-black/30 px-4 py-3 text-[15px] text-white outline-none focus:border-white/40" />
                </label>
                <div className="flex flex-wrap gap-2">
                  {QUESTION_CATEGORIES.map((c) => (
                    <button key={c} onClick={() => setCategory(c)} className={`cursor-pointer rounded-full border px-3.5 py-1.5 text-[13px] font-semibold capitalize ${category === c ? "border-white bg-white text-ink" : "border-white/15 text-white/70"}`}>
                      {c}
                    </button>
                  ))}
                </div>
                <label className="block text-[12px] text-white/60">
                  How it resolves
                  <textarea value={description} maxLength={QUESTION_LIMITS.description} onChange={(e) => setDescription(e.target.value)} rows={3} placeholder="Resolves YES if… Resolves NO if… Invalid if…" className="mt-1.5 w-full rounded-2xl border border-white/12 bg-black/30 px-4 py-3 text-[14px] text-white outline-none focus:border-white/40" />
                </label>
                <label className="block text-[12px] text-white/60">
                  Resolution source
                  <input value={source} maxLength={QUESTION_LIMITS.resolutionSource} onChange={(e) => setSource(e.target.value)} placeholder="Official league site" className="mt-1.5 w-full rounded-2xl border border-white/12 bg-black/30 px-4 py-3 text-[14px] text-white outline-none focus:border-white/40" />
                </label>
              </div>
            )}
            <label className="mt-4 block text-[12px] text-white/60" data-tour="expiry">
              Expiry
              <input type="datetime-local" value={expiry} onChange={(e) => setExpiry(e.target.value)} className="mt-1.5 w-full rounded-2xl border border-white/12 bg-black/30 px-4 py-3 text-[15px] text-white [color-scheme:dark] sm:block sm:w-auto" />
            </label>
          </Panel>
          {kind === "longtail" && longTail.insight && <RiskCard insight={{ data: longTail.insight, loading: false, volLoading: !longTail.insight.vol && !longTail.insight.volError, error: null }} now={Math.floor(Date.now() / 1000)} title="Risk for traders (CoinGecko)" />}
        </div>

        <aside className="lg:sticky lg:top-24 lg:self-start">
          <div className="glass space-y-4 rounded-[26px] p-5" data-tour="seed">
          <AmountInput label="Seed liquidity" value={seed} onChange={setSeed} hint={<span className="num">min {usd(risk.minSeedLiquidity, 0)}</span>} />
          <div className="num space-y-1.5 rounded-2xl bg-black/25 p-4 text-[13px] text-white/65">
            <div className="flex justify-between"><span>Seed (you own the LP)</span><span>{usd(seedValue ?? 0n)}</span></div>
            <div className="flex justify-between"><span>Creator bond</span><span>{usd(risk.creatorBond)}</span></div>
            {opening?.trade && (
              <div className="flex justify-between"><span>Opening trade ({opening.trade.side.toUpperCase()}, you keep the shares)</span><span>{usd(opening.trade.usdcIn)}</span></div>
            )}
            <div className="flex justify-between border-t border-white/10 pt-1.5 font-semibold text-white"><span>Total</span><span>{usd(cost)}</span></div>
          </div>
          <p className="rounded-2xl bg-white/5 p-3 text-[13px] text-white/80">{question.title || "Your question appears here."}</p>
          {opening && (
            <p className="rounded-2xl border border-white/10 bg-black/20 p-3 text-[13px] text-white/80">
              {opening.target !== null ? (
                <>
                  Opening odds set by CoinGecko volatility model: <b className="num text-white">{pct(opening.target, 0)} YES</b>
                  {opening.trade ? (
                    <span className="mt-1 block text-[12px] text-white/50">
                      After launch, a first buy of {opening.trade.side.toUpperCase()} moves the pool from 50% to {pct(opening.trade.priceAfter, 1)}. Model odds are clamped to 5–95%.
                    </span>
                  ) : (
                    <span className="mt-1 block text-[12px] text-white/50">That's already where the pool opens, so no opening trade is needed.</span>
                  )}
                </>
              ) : (
                "Opening odds: 50% YES. The volatility model is unavailable, so no opening trade."
              )}
            </p>
          )}
          {blocked && <Blocked>{blocked}</Blocked>}
          {err && <Blocked>{err}</Blocked>}
          {followUp && err && (
            <div className="flex gap-2">
              <Button
                className="flex-1"
                busy={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await send(followUp.ixs, "Set opening odds (2/2)");
                    router.push(`/markets/${followUp.market.toBase58()}`);
                  } catch (e) {
                    setErr(`Opening trade failed again: ${e instanceof Error ? e.message : String(e)}`);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Retry opening trade
              </Button>
              <Button tone="ghost" onClick={() => router.push(`/markets/${followUp.market.toBase58()}`)}>
                Skip
              </Button>
            </div>
          )}
          {progress && <p className="text-[13px] text-white/70" aria-live="polite">{progress}</p>}
          <Button className="w-full" disabled={!!blocked || !!followUp || pass.loading} busy={busy} onClick={submit}>
            {!pass.loading && !pass.data && !ENV.worldIdPass ? "Get creator pass + launch market" : "Launch market"}
          </Button>
          </div>
        </aside>
      </div>
    </div>
  );
}
