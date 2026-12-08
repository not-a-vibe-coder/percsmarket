"use client";

/**
 * Margin-account health, priced the way the program prices it (BACKEND.md §8):
 * USDC + haircut pledges (tokens, parlay tickets) vs. position IM/MM.
 * Borrow fees are left out (they're tiny on demo timescales), so this is a
 * close estimate; the program re-checks everything on chain.
 */
import { useMemo } from "react";
import { PublicKey } from "@solana/web3.js";
import {
  PRICE_SCALE,
  accountHealth,
  applyHaircut,
  cashOutValue,
  hParlay,
  hToken,
  healthState,
  imFrac,
  mmFrac,
  notional,
  pnl,
  sidePrice,
  type AccountHealth,
  type HealthState,
  type Side,
} from "@percsmarket/sdk";
import { pda } from "@percsmarket/sdk/pda";
import { useChain } from "@/lib/chain/ChainProvider";
import { useNow, usePoll, type Portfolio } from "@/lib/chain/hooks";
import type { IndexedMarket } from "@/lib/useMarketIndex";

export interface CollateralLayer {
  key: string;
  kind: "usdc" | "token" | "parlay";
  label: string;
  side?: Side;
  market?: string;
  ticket?: string;
  amount?: bigint;
  /** Market value before the haircut. */
  raw: bigint;
  /** What it counts for as collateral. */
  counted: bigint;
  haircut: bigint;
  accent: string;
}

export interface HealthView {
  layers: CollateralLayer[];
  health: AccountHealth;
  state: HealthState;
}

export function useHealth(p: Portfolio | undefined, index: Map<string, IndexedMarket>): HealthView | null {
  const { connection, owner, risk } = useChain();
  const now = useNow();
  const margin = p?.margin ?? null;

  // escrow balances of pledged YES/NO tokens
  const escrows = usePoll(
    owner && margin ? async () => {
      const out = new Map<string, bigint>();
      for (const pl of margin.pledges) {
        if (pl.kind !== "token") continue;
        const mint = pl.side === "yes" ? pda.yesMint(new PublicKey(pl.market)) : pda.noMint(new PublicKey(pl.market));
        const bal = await connection.getTokenAccountBalance(pda.escrow(new PublicKey(margin.address), mint)).catch(() => null);
        out.set(`${pl.market}:${pl.side}`, BigInt(bal?.value.amount ?? "0"));
      }
      return out;
    } : null,
    [owner?.toBase58(), margin?.address, margin?.pledges.length],
    15_000,
  );

  return useMemo(() => {
    if (!margin) return null;
    const decayOf = (im: IndexedMarket) => ({ ...risk, tauRamp: im.m.tauRamp, tauCut: im.m.tauCut });
    const tauOf = (im: IndexedMarket) => BigInt(Math.max(0, im.m.expiry - now));
    const layers: CollateralLayer[] = [{ key: "usdc", kind: "usdc", label: "USDC", raw: margin.usdc, counted: margin.usdc, haircut: 0n, accent: "#22d3ee" }];

    for (const pl of margin.pledges) {
      if (pl.kind === "token") {
        const im = index.get(pl.market);
        if (!im) continue;
        const amount = escrows.data?.get(`${pl.market}:${pl.side}`) ?? 0n;
        const price = sidePrice(pl.side, im.m.mark);
        const raw = (amount * price) / PRICE_SCALE;
        const h = hToken(price, tauOf(im), risk, decayOf(im));
        layers.push({ key: `${pl.market}:${pl.side}`, kind: "token", label: im.title, side: pl.side, market: pl.market, amount, raw, counted: applyHaircut(raw, h), haircut: h, accent: im.accent });
      } else {
        const t = p?.tickets.find((x) => x.address === pl.ticket);
        if (!t) continue;
        const legs = t.legs.map((l) => ({ ...l, mark: index.get(l.market)?.m.mark ?? l.entry }));
        const raw = cashOutValue(t.stake, legs, risk);
        let worst = 0n;
        for (const l of t.legs) {
          const im = index.get(l.market);
          if (!im || l.state !== "open") continue;
          const h = hToken(sidePrice(l.side, im.m.mark), tauOf(im), risk, decayOf(im));
          if (h > worst) worst = h;
        }
        const h = hParlay(worst, risk);
        layers.push({ key: pl.ticket, kind: "parlay", label: `${t.legs.length}-leg parlay`, ticket: pl.ticket, raw, counted: applyHaircut(raw, h), haircut: h, accent: "#ec4899" });
      }
    }

    const positions = (p?.positions ?? []).flatMap((pos) => {
      const im = index.get(pos.market);
      if (!im) return [];
      const mk = sidePrice(pos.side, im.m.mark);
      const d = decayOf(im);
      const tau = tauOf(im);
      return [{ notional: notional(pos.shares, mk), pnl: pnl(pos.shares, mk, pos.entry), borrowFee: 0n, imFrac: imFrac(tau, d), mmFrac: mmFrac(tau, d) }];
    });
    const health = accountHealth(
      margin.usdc,
      layers.filter((l) => l.kind !== "usdc").map((l) => l.counted),
      positions,
      margin.debt,
    );
    return { layers, health, state: healthState(health) };
  }, [margin, p?.positions, p?.tickets, index, escrows.data, risk, now]);
}
