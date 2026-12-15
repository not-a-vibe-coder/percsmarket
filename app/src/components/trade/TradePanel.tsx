"use client";

import { useMemo, useRef, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import {
  BPS,
  PRICE_SCALE,
  USDC_UNIT,
  buy as ammBuy,
  decayPhase,
  leverageCap,
  imFrac,
  legEntryPrice,
  sell as ammSell,
  sidePrice,
  toNumber,
  type Side,
} from "@percsmarket/sdk";
import { useChain } from "@/lib/chain/ChainProvider";
import type { MarketView } from "@/lib/chain/decode";
import { useNow, usePortfolio, useWalletBalances } from "@/lib/chain/hooks";
import { parseUsd, pct, timeLeft, usd } from "@/lib/format";
import { isTrading } from "@/lib/markets";
import { AmountInput, Tabs } from "@/components/app/ui";
import { Ticket } from "@/components/app/Ticket";
import { DecayChart } from "./DecayChart";
import { OrderTicket, type OrderReceipt } from "./OrderTicket";
import type { LeverageGuard } from "./RiskCard";

type Mode = "buy" | "sell" | "lev";
const YES_TINT = "#4ade80";
const NO_TINT = "#fb7185";
const fmtUnits = (x: bigint) => toNumber(x, USDC_UNIT).toLocaleString("en-US", { maximumFractionDigits: 2 });

export function TradePanel({ m, initialSide = "yes", initialPicked = false, guard = null }: { m: MarketView; initialSide?: Side; initialPicked?: boolean; guard?: LeverageGuard | null }) {
  const { client, owner, risk, send } = useChain();
  const now = useNow();
  const balances = useWalletBalances();
  const portfolio = usePortfolio();
  const [mode, setMode] = useState<Mode>("buy");
  const [side, setSide] = useState<Side>(initialSide);
  // coupon flow: tap a side ticket → it dissolves into the order chip → the row swaps for a "picked" banner
  const [hasPick, setHasPick] = useState(initialPicked);
  const [choosing, setChoosing] = useState(!initialPicked);
  const [pick, setPick] = useState<{ id: number; source: HTMLElement | null } | null>(null);
  const ticketRefs = useRef<Record<Side, HTMLSpanElement | null>>({ yes: null, no: null });
  const [amount, setAmount] = useState("");
  const [lev, setLev] = useState(3);

  const trading = isTrading(m, now);
  const tau = BigInt(Math.max(0, m.expiry - now));
  const decay = { ...risk, tauRamp: m.tauRamp, tauCut: m.tauCut };
  const capScaled = leverageCap(tau, decay); // PRICE_SCALE-scaled multiplier
  const cap = toNumber(capScaled);
  // entry = side mark + open spread (absolute, as open_position computes it); the spread is booked
  // as an immediate loss of spread/entry per $ of notional, so reachable leverage sits a bit below the cap
  const entryEst = legEntryPrice(side, m.mark, risk.openSpreadBps);
  const lossFrac = Number(risk.openSpreadBps) / Number(BPS) / toNumber(entryEst);
  const chainCap = Math.max(1, Math.floor(((cap / (1 + lossFrac * cap)) * 0.99) * 10) / 10);
  // CoinGecko risk guard (UI only): never raises the cap, only lowers it
  const guarded = !!guard && guard.cap < chainCap;
  const effCap = guarded ? Math.max(1, guard!.cap) : chainCap;
  const levShown = Math.min(lev, effCap);
  const phase = decayPhase(tau, decay);

  const walletUsdc = balances.data?.usdc ?? 0n;
  const sideMint = side === "yes" ? m.yesMint : m.noMint;
  const held = balances.data?.byMint.get(sideMint) ?? 0n;
  const marginUsdc = portfolio.data?.margin?.usdc ?? 0n;
  const pool = { rYes: m.rYes, rNo: m.rNo };
  const price = sidePrice(side, m.spot);
  const tint = side === "yes" ? YES_TINT : NO_TINT;
  const value = parseUsd(amount);

  const quote = useMemo(() => {
    if (!value) return null;
    try {
      if (mode === "buy") {
        const f = ammBuy(pool, side, value, m.feeBps);
        return { kind: "buy" as const, shares: f.out, avg: (value * PRICE_SCALE) / f.out, fee: f.fee };
      }
      if (mode === "sell") {
        const f = ammSell(pool, side, value, m.feeBps);
        return { kind: "sell" as const, out: f.out, fee: f.fee };
      }
      const notional = (value * BigInt(Math.round(levShown * 100))) / 100n;
      const entry = entryEst;
      const shares = (notional * PRICE_SCALE) / entry;
      const im = (notional * imFrac(tau, decay)) / PRICE_SCALE;
      const deposit = value > marginUsdc ? value - marginUsdc : 0n;
      return { kind: "lev" as const, notional, entry, shares, im, deposit };
    } catch {
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, mode, side, m.rYes, m.rNo, m.mark, m.feeBps, levShown, tau, marginUsdc, entryEst]);

  // ── blocked states, always spelled out ──
  let blocked: string | undefined;
  if (!owner) blocked = "Connect your wallet to trade.";
  else if (!hasPick) blocked = "Tap YES or NO to pick a side.";
  else if (!trading) blocked = m.status === "trading" ? "This market has expired. Trading is closed while it resolves." : "This market is no longer trading.";
  else if (mode === "lev" && phase === "cutoff") blocked = `Leverage cap is 1x within ${timeLeft(Number(m.tauCut))} of expiry. Use spot instead.`;
  else if (mode === "lev" && guarded && effCap <= 1) blocked = `Leverage is off in the app for this market: ${guard!.reason}. Spot trading still works.`;
  else if (mode === "lev" && effCap <= 1) blocked = "Leverage cap has decayed to 1x. Use spot instead.";
  else if (!value) blocked = undefined;
  else if (mode === "buy" && value > walletUsdc) blocked = `You have ${usd(walletUsdc)} USDC. Grab test USDC from the faucet.`;
  else if (mode === "sell" && value > held) blocked = `You hold ${fmtUnits(held)} ${side.toUpperCase()} shares.`;
  else if (mode === "lev" && quote?.kind === "lev" && quote.deposit > walletUsdc) blocked = `Needs ${usd(quote.deposit)} from your wallet; you have ${usd(walletUsdc)}.`;
  else if (!quote) blocked = "Amount is too small for this pool.";

  const place = async (): Promise<OrderReceipt> => {
    if (!owner || !value || !quote) throw new Error("Enter an amount first.");
    const market = new PublicKey(m.address);
    if (quote.kind === "buy") {
      const ixs = await client.buy(owner, market, side, value, (quote.shares * 98n) / 100n);
      const sig = await send(ixs, `Buy ${side.toUpperCase()}`);
      return { title: "Order placed", lines: [`${fmtUnits(quote.shares)} ${side.toUpperCase()} shares · ${usd(value)} paid`, `Pays ${usd(quote.shares)} if ${side.toUpperCase()}`], signature: sig };
    }
    if (quote.kind === "sell") {
      const ixs = await client.sell(owner, market, side, value, (quote.out * 98n) / 100n);
      const sig = await send(ixs, `Sell ${side.toUpperCase()}`);
      return { title: "Sold", lines: [`${fmtUnits(value)} ${side.toUpperCase()} shares sold`, `${usd(quote.out)} received`], signature: sig };
    }
    // leverage: the margin account must exist before open_position lists its health accounts
    const hasMargin = !!portfolio.data?.margin;
    if (quote.deposit > 0n && !hasMargin) {
      await send(await client.deposit(owner, quote.deposit), "Fund margin account");
    }
    const open = await client.openPosition(owner, market, side, quote.notional);
    const pre = quote.deposit > 0n && hasMargin ? await client.deposit(owner, quote.deposit) : [];
    const sig = await send([...pre, ...open.ixs], `Open ${levShown}x ${side.toUpperCase()}`);
    return {
      title: "Position opened",
      lines: [`${levShown}x ${side.toUpperCase()} · ${usd(quote.notional)} exposure`, `${fmtUnits(quote.shares)} shares at ~${pct(quote.entry, 1)}`],
      signature: sig,
    };
  };

  const total = quote?.kind === "sell" ? toNumber(quote.out, USDC_UNIT) : toNumber(value ?? 0n, USDC_UNIT);
  const note =
    !quote
      ? mode === "lev"
        ? `Up to ${effCap}x right now`
        : `${side.toUpperCase()} at ${pct(price, 1)}`
      : quote.kind === "buy"
        ? `Pays ${usd(quote.shares)} if ${side.toUpperCase()} (+${(((toNumber(quote.shares, USDC_UNIT) / total) - 1) * 100).toFixed(0)}%)`
        : quote.kind === "sell"
          ? `${fmtUnits(value!)} shares · fee ${usd(quote.fee)}`
          : `${usd(quote.notional)} exposure · ${levShown}x${quote.deposit > 0n ? ` · deposits ${usd(quote.deposit)}` : ""}`;

  return (
    <div className="glass rounded-[26px] p-4 sm:p-5">
      <Tabs<Mode>
        tour="trade-modes"
        value={mode}
        onChange={(v) => (setMode(v), setAmount(""))}
        items={[
          { id: "buy", label: "Buy" },
          { id: "sell", label: "Sell" },
          { id: "lev", label: "Leverage", tour: "tab-leverage" },
        ]}
      />

      <div className="tp-slot mt-4">
        <div className={`tp-row ${choosing ? "" : "is-off"}`} aria-hidden={!choosing}>
          {(["yes", "no"] as const).map((s) => {
            const p = sidePrice(s, m.spot);
            return (
              <button
                key={s}
                type="button"
                tabIndex={choosing ? 0 : -1}
                aria-label={`Pick ${s.toUpperCase()} at ${pct(p)}`}
                className="cursor-pointer text-left"
                onClick={() => {
                  if (!choosing) return;
                  setSide(s);
                  setHasPick(true);
                  setPick({ id: Date.now(), source: ticketRefs.current[s] });
                }}
              >
                <Ticket
                  ref={(el) => {
                    ticketRefs.current[s] = el;
                  }}
                  kind={s}
                  tag={s === "yes" ? "Bet it happens" : "Bet it doesn't"}
                  code={s.toUpperCase()}
                  right={pct(p)}
                  dim={hasPick && side !== s}
                />
              </button>
            );
          })}
        </div>
        <div className={`tp-banner ${choosing ? "" : "is-on"}`} aria-hidden={choosing}>
          <span className={`num grid size-8 shrink-0 place-items-center rounded-full text-[12px] font-bold text-ink ${side === "yes" ? "bg-yes" : "bg-no"}`}>{side === "yes" ? "Y" : "N"}</span>
          <span className="min-w-0 flex-1">
            <span className="block text-[14px] font-semibold">{side.toUpperCase()} picked</span>
            <span className={`num block text-[12px] ${side === "yes" ? "text-yes" : "text-no"}`}>
              {pct(price, 1)} now · each share pays $1 if {side.toUpperCase()}
            </span>
          </span>
          <button type="button" tabIndex={choosing ? -1 : 0} onClick={() => {
              for (const el of Object.values(ticketRefs.current)) if (el) el.style.clipPath = "";
              setChoosing(true);
            }} aria-label="Change side" className="grid size-7 cursor-pointer place-items-center rounded-full bg-white/10 text-white/70 hover:bg-white/20 hover:text-white">
            <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden>
              <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <style>{`
          .tp-slot{display:grid}
          .tp-slot>*{grid-area:1/1}
          .tp-row{display:grid;grid-template-columns:1fr 1fr;gap:10px;transition:opacity .16s ease .14s,filter .16s ease .14s,transform .16s ease .14s}
          .tp-row.is-off{opacity:0;filter:blur(6px);transform:scale(.98);pointer-events:none;transition-delay:0s}
          .tp-banner{display:flex;align-items:center;gap:12px;align-self:center;height:56px;padding:0 10px 0 12px;border-radius:16px;background:rgba(0,0,0,.35);box-shadow:inset 0 0 0 1px rgba(255,255,255,.07);opacity:0;transform:translateY(6px);filter:blur(4px);pointer-events:none;transition:opacity .2s ease,transform .2s ease,filter .2s ease}
          .tp-banner.is-on{opacity:1;transform:none;filter:none;pointer-events:auto;transition:opacity .3s ease .14s,transform .3s cubic-bezier(.2,.8,.2,1) .14s,filter .3s ease .14s}
          @media (prefers-reduced-motion:reduce){.tp-row,.tp-banner{transition:opacity .2s linear!important;transform:none!important;filter:none!important}}
        `}</style>
      </div>

      <div className="mt-4">
        <AmountInput
          label={mode === "sell" ? "Shares to sell" : mode === "lev" ? "Margin" : "Amount"}
          suffix={mode === "sell" ? side.toUpperCase() : "USDC"}
          value={amount}
          onChange={setAmount}
          invalid={!!value && !!blocked}
          hint={
            owner && (
              <span className="num">
                {mode === "sell" ? `Held ${fmtUnits(held)}` : mode === "lev" ? `Margin ${usd(marginUsdc)} · Wallet ${usd(walletUsdc)}` : `Wallet ${usd(walletUsdc)}`}
              </span>
            )
          }
          max={owner ? () => setAmount(toNumber(mode === "sell" ? held : mode === "lev" ? walletUsdc + marginUsdc : walletUsdc, USDC_UNIT).toString()) : undefined}
        />
      </div>

      {mode === "lev" && (
        <div className="mt-4">
          <div className="flex items-baseline justify-between text-[12px] text-white/60">
            <span>Leverage</span>
            <span className="num text-[20px] font-bold text-white">{levShown.toFixed(1)}x</span>
          </div>
          <input
            type="range"
            min={1}
            max={Math.max(1, effCap)}
            step={0.1}
            value={levShown}
            onChange={(e) => setLev(Number(e.target.value))}
            disabled={effCap <= 1}
            className="mt-2 w-full accent-pink"
            aria-label="Leverage"
          />
          <div className="num mt-1 flex justify-between text-[11px] text-white/45">
            <span>1x</span>
            <span>
              cap {cap.toFixed(1)}x · {phase === "full" ? "full leverage" : phase === "ramp" ? "decaying" : phase === "cutoff" ? "1x cutoff" : "expired"}
            </span>
          </div>
          {guarded && (
            <p className="mt-2 rounded-xl border border-amber/30 bg-amber/10 px-3 py-2 text-[12px] text-amber">
              App limit {effCap}x: {guard!.reason}. UI guard only; the on-chain cap is {cap.toFixed(1)}x.
            </p>
          )}
          <div className="mt-3 rounded-2xl bg-black/20 p-2" data-tour="decay-chart">
            <DecayChart tau={tau} params={decay} compact accent={tint} />
          </div>
        </div>
      )}

      <div className="mt-4">
        <OrderTicket
          picked={hasPick}
          pick={pick}
          onLanded={() => setChoosing(false)}
          code={side.toUpperCase()}
          percent={toNumber(price) * 100}
          tint={tint}
          total={total}
          note={note}
          noteTone={mode === "lev" ? "muted" : "good"}
          label={mode === "sell" ? "Sell" : mode === "lev" ? "Open position" : "Place order"}
          disabled={!!blocked || !quote}
          disabledReason={blocked}
          onPlace={place}
          onReset={() => setAmount("")}
          resetLabel="New order"
        />
      </div>
    </div>
  );
}
