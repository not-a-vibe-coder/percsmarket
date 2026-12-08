"use client";

import { useEffect, useMemo, useState } from "react";
import type { QuestionMeta } from "@percsmarket/sdk";
import type { MarketView } from "./chain/decode";
import { fetchQuestion, useMarkets } from "./chain/hooks";
import { marketCategory, marketTitle } from "./markets";

export interface IndexedMarket {
  m: MarketView;
  q: QuestionMeta | null | undefined;
  title: string;
  accent: string;
}

/** All markets keyed by address, with their questions loaded; shared by the slip, tickets and portfolio. */
export function useMarketIndex() {
  const markets = useMarkets();
  const [questions, setQuestions] = useState<Record<string, QuestionMeta | null>>({});

  useEffect(() => {
    for (const m of markets.data ?? []) {
      if (m.questionUri in questions) continue;
      fetchQuestion(m.questionUri).then((q) => setQuestions((s) => ({ ...s, [m.questionUri]: q })));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markets.data]);

  const byAddress = useMemo(() => {
    const map = new Map<string, IndexedMarket>();
    for (const m of markets.data ?? []) {
      const q = questions[m.questionUri];
      map.set(m.address, { m, q, title: marketTitle(m, q), accent: marketCategory(m, q).accent });
    }
    return map;
  }, [markets.data, questions]);

  return { byAddress, loading: markets.loading && !markets.data, error: markets.error };
}
