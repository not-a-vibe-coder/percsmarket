"use client";

/** Parlay slip legs, kept across pages and reloads (localStorage). */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { Side } from "@percsmarket/sdk";

export interface SlipPick {
  market: string;
  side: Side;
}

interface SlipCtx {
  picks: SlipPick[];
  toggle: (p: SlipPick) => void;
  remove: (market: string) => void;
  clear: () => void;
  has: (market: string, side?: Side) => boolean;
}

const KEY = "percsmarket:slip";
const Ctx = createContext<SlipCtx | null>(null);

export function SlipProvider({ children, maxLegs = 5 }: { children: React.ReactNode; maxLegs?: number }) {
  const [picks, setPicks] = useState<SlipPick[]>([]);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || "[]");
      if (Array.isArray(saved)) setPicks(saved.filter((p) => p?.market && (p.side === "yes" || p.side === "no")));
    } catch {}
  }, []);
  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(picks));
  }, [picks]);

  const toggle = useCallback(
    (p: SlipPick) =>
      setPicks((cur) => {
        const same = cur.find((x) => x.market === p.market);
        if (same?.side === p.side) return cur.filter((x) => x.market !== p.market);
        if (same) return cur.map((x) => (x.market === p.market ? p : x)); // one leg per market: switch side
        return cur.length >= maxLegs ? cur : [...cur, p];
      }),
    [maxLegs],
  );
  const value = useMemo<SlipCtx>(
    () => ({
      picks,
      toggle,
      remove: (m) => setPicks((c) => c.filter((x) => x.market !== m)),
      clear: () => setPicks([]),
      has: (m, s) => picks.some((x) => x.market === m && (!s || x.side === s)),
    }),
    [picks, toggle],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSlip() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useSlip must be used inside <SlipProvider>");
  return c;
}
