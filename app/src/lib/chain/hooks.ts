"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { pda } from "@percsmarket/sdk/pda";
import type { QuestionMeta } from "@percsmarket/sdk";
import { api } from "@/lib/api";
import { ENV } from "@/lib/env";
import { useChain } from "./ChainProvider";
import { marginView, marketView, positionView, ticketView, type MarginView, type MarketView, type PositionView, type TicketView } from "./decode";

export interface Loadable<T> {
  data: T | undefined;
  error: string | null;
  loading: boolean;
  reload: () => void;
}

/** Run `fn` now, every `ms`, and after every confirmed transaction. */
export function usePoll<T>(fn: (() => Promise<T>) | null, deps: unknown[], ms = 10_000): Loadable<T> {
  const { version } = useChain();
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  useEffect(() => {
    if (!fnRef.current) {
      setLoading(false);
      return;
    }
    let live = true;
    const run = () =>
      fnRef.current?.()
        .then((d) => live && (setData(d), setError(null)))
        .catch((e: Error) => live && setError(e?.message ?? "Failed to load"))
        .finally(() => live && setLoading(false));
    run();
    const t = ms > 0 ? setInterval(run, ms) : undefined;
    return () => {
      live = false;
      if (t) clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, version, tick, ms, fn === null]);

  return { data, error, loading, reload: useCallback(() => setTick((t) => t + 1), []) };
}

/** Unix seconds, ticking once a second. */
export function useNow() {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

export function useMarkets(): Loadable<MarketView[]> {
  const { client } = useChain();
  return usePoll(
    async () => {
      const all = await (client.program.account as any).market.all();
      return (all as Array<{ publicKey: PublicKey; account: unknown }>).map((a) => marketView(a.publicKey, a.account)).sort((a, b) => a.expiry - b.expiry);
    },
    [client],
    15_000,
  );
}

export function useMarket(address: string | null): Loadable<MarketView | null> {
  const { client, connection } = useChain();
  const state = usePoll(
    address ? async () => {
      const m = await client.market(new PublicKey(address));
      return m ? marketView(address, m) : null;
    } : null,
    [client, address],
    20_000,
  );
  // live: re-read whenever the market account changes
  const { reload } = state;
  useEffect(() => {
    if (!address) return;
    const id = connection.onAccountChange(new PublicKey(address), () => reload(), "confirmed");
    return () => void connection.removeAccountChangeListener(id);
  }, [connection, address, reload]);
  return state;
}

const questionCache = new Map<string, Promise<QuestionMeta | null>>();

/** Question body for a market's question_uri (null when the indexer doesn't have it). */
export function fetchQuestion(uri: string): Promise<QuestionMeta | null> {
  if (!questionCache.has(uri)) {
    questionCache.set(
      uri,
      api.question(uri).then((q) => q.body).catch(() => {
        questionCache.delete(uri);
        return null;
      }),
    );
  }
  return questionCache.get(uri)!;
}

export function useQuestion(uri: string | undefined) {
  const [q, setQ] = useState<QuestionMeta | null | undefined>(undefined);
  useEffect(() => {
    if (!uri) return;
    let live = true;
    fetchQuestion(uri).then((r) => live && setQ(r));
    return () => {
      live = false;
    };
  }, [uri]);
  return q;
}

/** mint → raw balance for every SPL token the owner holds, plus SOL lamports. */
export function useWalletBalances() {
  const { connection, owner } = useChain();
  return usePoll(
    owner ? async () => {
      const [tokens, lamports] = await Promise.all([
        connection.getParsedTokenAccountsByOwner(owner, { programId: new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA") }),
        connection.getBalance(owner),
      ]);
      const byMint = new Map<string, bigint>();
      for (const t of tokens.value) {
        const info = (t.account.data as any).parsed.info;
        byMint.set(info.mint, (byMint.get(info.mint) ?? 0n) + BigInt(info.tokenAmount.amount));
      }
      return { byMint, usdc: byMint.get(ENV.usdcMint) ?? 0n, lamports };
    } : null,
    [connection, owner?.toBase58()],
    15_000,
  );
}

export interface Portfolio {
  margin: MarginView | null;
  positions: PositionView[];
  tickets: TicketView[];
}

export function usePortfolio(): Loadable<Portfolio> {
  const { client, owner } = useChain();
  return usePoll(
    owner ? async () => {
      const acct = client.program.account as any;
      const [m, tickets] = await Promise.all([
        client.marginAccount(owner),
        acct.parlayTicket.all([{ memcmp: { offset: 8, bytes: owner.toBase58() } }]),
      ]);
      const margin = m ? marginView(pda.margin(owner), m) : null;
      const positions: PositionView[] = [];
      for (const p of margin?.positions ?? []) {
        const pos = await client.position(new PublicKey(p));
        if (pos) positions.push(positionView(new PublicKey(p), pos));
      }
      return {
        margin,
        positions,
        tickets: (tickets as Array<{ publicKey: PublicKey; account: unknown }>).map((t) => ticketView(t.publicKey, t.account)),
      };
    } : null,
    [client, owner?.toBase58()],
    12_000,
  );
}

/** The connected wallet's creator pass (HumanPass), if it registered one. */
export function useHumanPass() {
  const { client, owner } = useChain();
  return usePoll(
    owner ? async () => {
      const passes = await (client.program.account as any).humanPass.all([{ memcmp: { offset: 8, bytes: owner.toBase58() } }]);
      const p = passes[0];
      return p ? { address: p.publicKey as PublicKey, openMarkets: Number(p.account.openMarketsCount) } : null;
    } : null,
    [client, owner?.toBase58()],
    0,
  );
}

export const usdcAta = (owner: PublicKey) => getAssociatedTokenAddressSync(new PublicKey(ENV.usdcMint), owner, true);
