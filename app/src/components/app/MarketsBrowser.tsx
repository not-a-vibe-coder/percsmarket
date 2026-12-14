"use client";

import { TrendingStrip } from "./TrendingStrip";
import { useEffect, useMemo, useState } from "react";
import type { QuestionMeta } from "@percsmarket/sdk";
import { CATEGORIES } from "@/content/categories";
import { fetchQuestion, useMarkets, useNow } from "@/lib/chain/hooks";
import { isTrading, marketCategory, marketTitle } from "@/lib/markets";
import { MarketCard } from "./MarketCard";
import { Empty, Skeleton, Tabs } from "./ui";

type Filter = "all" | (typeof CATEGORIES)[number]["id"];
type View = "live" | "resolving" | "resolved";

export function MarketsBrowser() {
  const markets = useMarkets();
  const now = useNow();
  const [questions, setQuestions] = useState<Record<string, QuestionMeta | null>>({});
  const [filter, setFilter] = useState<Filter>("all");
  const [view, setView] = useState<View>("live");
  const [search, setSearch] = useState("");

  useEffect(() => {
    for (const m of markets.data ?? []) {
      if (m.questionUri in questions) continue;
      fetchQuestion(m.questionUri).then((q) => setQuestions((s) => ({ ...s, [m.questionUri]: q })));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markets.data]);

  const shown = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (markets.data ?? []).filter((m) => {
      const q = questions[m.questionUri];
      const bucket: View = m.status === "resolved" ? "resolved" : isTrading(m, now) ? "live" : "resolving";
      if (bucket !== view) return false;
      if (filter !== "all" && marketCategory(m, q).id !== filter) return false;
      return !term || marketTitle(m, q).toLowerCase().includes(term);
    });
  }, [markets.data, questions, filter, view, search, now]);

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[clamp(28px,4vw,44px)] font-bold tracking-tight">Markets</h1>
          <p className="mt-1 text-[15px] text-white/60">Trade YES/NO spot, go leveraged before the cap decays, or stack legs into a parlay.</p>
        </div>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search markets"
          className="glass h-11 w-full rounded-full px-5 text-[14px] text-white outline-none placeholder:text-white/40 sm:w-72"
        />
      </div>

      <div className="mt-6">
        <TrendingStrip />
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <Tabs<View>
          value={view}
          onChange={setView}
          items={[
            { id: "live", label: "Live" },
            { id: "resolving", label: "Resolving" },
            { id: "resolved", label: "Resolved" },
          ]}
          className="w-full sm:w-auto"
        />
        <div className="flex flex-wrap gap-2">
          {(["all", ...CATEGORIES.map((c) => c.id)] as Filter[]).map((f) => {
            const c = CATEGORIES.find((x) => x.id === f);
            return (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`cursor-pointer rounded-full border px-3.5 py-1.5 text-[13px] font-semibold transition ${filter === f ? "border-white bg-white text-ink" : "border-white/15 text-white/70 hover:text-white"}`}
              >
                {c?.label ?? "All"}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {markets.loading && !markets.data
          ? Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-[230px]" />)
          : shown.map((m) => <MarketCard key={m.address} m={m} q={questions[m.questionUri]} now={now} />)}
      </div>

      {markets.error && !markets.data && <p className="mt-6 text-[14px] text-no">Couldn&apos;t load markets: {markets.error}</p>}
      {markets.data && shown.length === 0 && (
        <div className="mt-6">
          <Empty
            title={view === "live" ? "No live markets here yet" : view === "resolving" ? "Nothing waiting on resolution" : "No resolved markets yet"}
            body={view === "live" ? "Connect a wallet, post a 50 USDC bond and 100 USDC seed liquidity, and launch one in a minute." : undefined}
            cta={view === "live" ? { href: "/create", label: "Create a market" } : undefined}
          />
        </div>
      )}
    </div>
  );
}
