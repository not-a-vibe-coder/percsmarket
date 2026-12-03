"use client";

import { useEffect, useState } from "react";
import { mulberry32 } from "./math";

/**
 * Preview-only mark feed: a bounded random walk around each base price so
 * the landing page can show cash-out values moving. Real marks come from the
 * indexer's realtime price_points channel (BACKEND.md §13.3).
 */
export function useLiveMarks(base: readonly number[], { every = 1400, step = 9000, seed = 1, enabled = true } = {}) {
  const [marks, setMarks] = useState(() => base.map((b) => BigInt(b)));
  useEffect(() => {
    if (!enabled) return;
    const rnd = mulberry32(seed);
    const id = window.setInterval(() => {
      setMarks((prev) =>
        prev.map((m, i) => {
          const b = base[i]!;
          const drift = (rnd() - 0.5) * 2 * step;
          const pull = (b - Number(m)) * 0.12;
          const next = Math.round(Math.min(950_000, Math.max(50_000, Number(m) + drift + pull)));
          return BigInt(next);
        }),
      );
    }, every);
    return () => window.clearInterval(id);
  }, [base, every, step, seed, enabled]);
  return marks;
}
