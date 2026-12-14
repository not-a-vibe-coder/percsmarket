"use client";

/** Parlay slip legs, kept across pages and reloads (localStorage). */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { Side } from "@percsmarket/sdk";

export interface SlipPick {
  market: string;
  side: Side;
}

/** The last leg added from a visible button: where its dust should fly from. */
export interface SlipAdd {
  id: number;
  market: string;
  side: Side;
  from: DOMRect;
}

interface SlipCtx {
  picks: SlipPick[];
  /** Pass the button that was tapped to send dust from it into the bet slip. */
  toggle: (p: SlipPick, from?: HTMLElement | null) => void;
  lastAdd: SlipAdd | null;
  remove: (market: string) => void;
  clear: () => void;
  has: (market: string, side?: Side) => boolean;
}

const KEY = "percsmarket:slip";
const Ctx = createContext<SlipCtx | null>(null);

export function SlipProvider({ children, maxLegs = 5 }: { children: React.ReactNode; maxLegs?: number }) {
  const [picks, setPicks] = useState<SlipPick[]>([]);
  const [lastAdd, setLastAdd] = useState<SlipAdd | null>(null);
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
    (p: SlipPick, from?: HTMLElement | null) => {
      const adding = !picks.some((x) => x.market === p.market && x.side === p.side) && (picks.some((x) => x.market === p.market) || picks.length < maxLegs);
      if (adding && from) setLastAdd({ id: Date.now(), market: p.market, side: p.side, from: from.getBoundingClientRect() });
      setPicks((cur) => {
        const same = cur.find((x) => x.market === p.market);
        if (same?.side === p.side) return cur.filter((x) => x.market !== p.market);
        if (same) return cur.map((x) => (x.market === p.market ? p : x)); // one leg per market: switch side
        return cur.length >= maxLegs ? cur : [...cur, p];
      });
    },
    [maxLegs, picks],
  );
  const value = useMemo<SlipCtx>(
    () => ({
      picks,
      toggle,
      lastAdd,
      remove: (m) => setPicks((c) => c.filter((x) => x.market !== m)),
      clear: () => setPicks([]),
      has: (m, s) => picks.some((x) => x.market === m && (!s || x.side === s)),
    }),
    [picks, toggle, lastAdd],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSlip() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useSlip must be used inside <SlipProvider>");
  return c;
}
