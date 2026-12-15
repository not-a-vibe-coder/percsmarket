"use client";

/** Markets dashboard on the 12-column bento: header chips, stat tiles, the deepest pool, launchpad, then the market grid with a closing-soon rail. */
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { CalendarDays, Clock3, Droplets, Radio, Search } from "lucide-react";
import { toNumber, type QuestionMeta } from "@percsmarket/sdk";
import { CATEGORIES } from "@/content/categories";
import { api } from "@/lib/api";
import { fetchQuestion, useMarkets, useNow, usePoll } from "@/lib/chain/hooks";
import type { MarketView } from "@/lib/chain/decode";
import { expiryCalendar, marketStats, poolValue } from "@/lib/dashboard";
import { pct, timeLeft, usd } from "@/lib/format";
import { isTrading, marketCategory, marketTitle } from "@/lib/markets";
import { Bento, Card, Cell, Chip, PageHead, Ring, StatTile } from "./grid";
import { MarketCard } from "./MarketCard";
import { TrendingStrip } from "./TrendingStrip";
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

  const all = markets.data ?? [];
  const nowMin = Math.floor(now / 60) * 60;
  const stats = useMemo(() => marketStats(all, nowMin), [all, nowMin]);
  const calendar = useMemo(() => expiryCalendar(all, nowMin), [all, nowMin]);

  const shown = useMemo(() => {
    const term = search.trim().toLowerCase();
    return all.filter((m) => {
      const q = questions[m.questionUri];
      const bucket: View = m.status === "resolved" ? "resolved" : isTrading(m, now) ? "live" : "resolving";
      if (bucket !== view) return false;
      if (filter !== "all" && marketCategory(m, q).id !== filter) return false;
      return !term || marketTitle(m, q).toLowerCase().includes(term);
    });
  }, [all, questions, filter, view, search, now]);

  const loading = markets.loading && !markets.data;
  const today = new Date(now * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric" });

  return (
    <div>
      <PageHead
        chips={
          <>
            <Chip icon={CalendarDays}>{today}</Chip>
            <Chip icon={Radio} value={loading ? "…" : stats.live} tone="yes">
              Live markets
            </Chip>
          </>
        }
        title="Markets"
        sub="Trade YES/NO spot, go leveraged before the cap decays, or stack legs into a parlay."
        right={
          <label className="glass flex h-11 w-full items-center gap-2 rounded-full px-4 sm:w-72">
            <Search size={16} className="shrink-0 text-white/50" aria-hidden />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search markets" aria-label="Search markets" className="w-full bg-transparent text-[14px] text-white outline-none placeholder:text-white/40" />
          </label>
        }
      />

      <Bento>
        <StatTile span={{ base: 2, md: 3, lg: 3 }} icon={Radio} label="Live markets" value={loading ? "…" : stats.live} badge={stats.closing24h ? `${stats.closing24h} <24h` : undefined} badgeTone="amber" hint="Markets currently trading" />
        <StatTile span={{ base: 2, md: 3, lg: 3 }} icon={Droplets} label="Liquidity in pools" value={loading ? "…" : usd(stats.liquidity, 0)} hint="Sum of live AMM pools at their spot price" />
        <StatTile span={{ base: 4, md: 2, lg: 3 }} icon={Clock3} label="Resolving" value={loading ? "…" : stats.resolving} unit={!loading && ` / ${stats.resolved} done`} hint="Expired markets waiting on an outcome / resolved" />
        <Featured m={stats.deepest} q={stats.deepest ? questions[stats.deepest.questionUri] : undefined} loading={loading} />

        <Cell span={{ base: 4, md: 8, lg: 9 }}>
          <TrendingStrip />
        </Cell>

        <Cell span={{ base: 4, md: 8, lg: 12 }} className="flex flex-wrap items-center gap-3 pt-2">
          <Tabs<View>
            value={view}
            onChange={setView}
            items={[
              { id: "live", label: `Live ${loading ? "" : stats.live}` },
              { id: "resolving", label: `Resolving ${loading ? "" : stats.resolving}` },
              { id: "resolved", label: `Resolved ${loading ? "" : stats.resolved}` },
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
                  className={`h-9 cursor-pointer rounded-full border px-3.5 text-[13px] font-semibold transition ${filter === f ? "border-white bg-white text-ink" : "border-white/15 text-white/70 hover:text-white"}`}
                >
                  {c?.label ?? "All"}
                </button>
              );
            })}
          </div>
        </Cell>

        <Cell span={{ base: 4, md: 8, lg: 8 }}>
          {markets.error && !markets.data ? (
            <p className="text-[14px] text-no">Couldn&apos;t load markets: {markets.error}</p>
          ) : markets.data && shown.length === 0 ? (
            <Empty
              title={view === "live" ? "No live markets here yet" : view === "resolving" ? "Nothing waiting on resolution" : "No resolved markets yet"}
              body={view === "live" ? "Connect a wallet, post a 50 USDC bond and 100 USDC seed liquidity, and launch one in a minute." : undefined}
              cta={view === "live" ? { href: "/create", label: "Create a market" } : undefined}
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2" data-tour="markets-list">
              {loading ? Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[230px]" />) : shown.map((m) => <MarketCard key={m.address} m={m} q={questions[m.questionUri]} now={now} />)}
            </div>
          )}
        </Cell>

        <Cell span={{ base: 4, md: 8, lg: 4 }} className="grid content-start gap-4 md:grid-cols-2 lg:grid-cols-1">
          <Card title="Closing soon" action={stats.closingSoon.length > 5 ? <span className="num text-[13px] text-white/55">5 of {stats.closingSoon.length}</span> : undefined}>
            {loading ? (
              <Skeleton className="h-48" />
            ) : stats.closingSoon.length === 0 ? (
              <p className="text-[13px] text-white/50">No live markets.</p>
            ) : (
              <ul className="space-y-3">
                {stats.closingSoon.slice(0, 5).map((m) => {
                  const cat = marketCategory(m, questions[m.questionUri]);
                  return (
                    <li key={m.address}>
                      <Link href={`/markets/${m.address}`} className="flex items-center gap-3 rounded-2xl p-1 transition hover:bg-white/5">
                        <Ring value={toNumber(m.spot)} color={cat.accent} label={pct(m.spot)} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[14px] font-medium">{marketTitle(m, questions[m.questionUri])}</span>
                          <span className="num block text-[12px] text-white/50">
                            {timeLeft(m.expiry - now)} left · {usd(poolValue(m), 0)} pool
                          </span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card title="Expiry calendar" action={<span className="text-[13px] text-white/60">{new Date(now * 1000).toLocaleDateString("en-US", { month: "long" })}</span>}>
            <div className="grid grid-cols-7 gap-y-2 text-center">
              {calendar.slice(0, 7).map((d) => (
                <span key={`w${d.start}`} className="text-[11px] text-white/45">
                  {d.weekday}
                </span>
              ))}
              {calendar.map((d) => {
                const past = d.start + 86_400 <= now;
                return (
                  <span key={d.start} className="grid place-items-center" title={d.count ? `${d.count} market${d.count > 1 ? "s" : ""} expire${d.count > 1 ? "" : "s"}` : undefined}>
                    <span
                      className={`num relative grid size-9 place-items-center rounded-full text-[13px] ${
                        d.isToday ? "bg-white font-semibold text-ink" : d.count ? "border border-violet text-white" : past ? "text-white/30" : "border border-white/10 text-white/75"
                      }`}
                    >
                      {d.day}
                      {d.count > 0 && <span className="num absolute -top-1 -right-1 grid size-4 place-items-center rounded-full bg-pink text-[9px] font-bold text-white">{d.count}</span>}
                    </span>
                  </span>
                );
              })}
            </div>
            <p className="mt-3 text-[12px] text-white/45">Numbered days have markets expiring (any not yet resolved).</p>
          </Card>
        </Cell>
      </Bento>
    </div>
  );
}

/** The deepest live pool: its odds and hourly volume from the indexer's candles. */
function Featured({ m, q, loading }: { m: MarketView | null; q: QuestionMeta | null | undefined; loading: boolean }) {
  const candles = usePoll(m ? () => api.candles(m.address, "1h") : null, [m?.address], 60_000);
  const bars = (candles.data ?? []).slice(-36);
  const vols = bars.map((c) => Number(c.volume));
  const max = Math.max(1, ...vols);
  const fmt = (t: number) => new Date(t * 1000).toLocaleString("en-US", { weekday: "short", hour: "numeric" });
  return (
    <Card span={{ base: 4, md: 8, lg: 3, rows: 2 }} title="Deepest pool" action={m && <span className="num text-[12px] text-white/55">{usd(poolValue(m), 0)}</span>}>
      {loading ? (
        <Skeleton className="h-full min-h-48" />
      ) : !m ? (
        <p className="text-[13px] text-white/50">No live markets yet.</p>
      ) : (
        <div className="flex flex-1 flex-col">
          <p className="line-clamp-2 text-[14px] leading-snug text-white/80">{marketTitle(m, q)}</p>
          <p className="num mt-2 text-[40px] leading-none font-semibold">
            {pct(m.spot)}
            <span className="ml-1 text-[14px] font-medium text-white/55">YES</span>
          </p>
          <div className="mt-4 mb-4 flex h-20 items-end gap-[3px]" role="img" aria-label="Hourly volume">
            {bars.length === 0 ? (
              <span className="self-center text-[12px] text-white/45">{candles.loading ? "Loading volume…" : "No trades yet. The bars fill in as people trade."}</span>
            ) : (
              bars.map((c, i) => <span key={c.time} className="flex-1 rounded-t-[2px] bg-amber/90" style={{ height: `${Math.max(4, (vols[i]! / max) * 100)}%` }} title={`${fmt(c.time)} · ${c.trades} trades`} />)
            )}
          </div>
          {bars.length > 0 && (
            <div className="num mt-1.5 flex justify-between text-[10px] text-white/40">
              <span>{fmt(bars[0]!.time)}</span>
              <span>hourly volume</span>
              <span>{fmt(bars[bars.length - 1]!.time)}</span>
            </div>
          )}
          <Link href={`/markets/${m.address}`} className="pm-fill pm-fill-light mt-auto inline-flex h-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-[13px] font-semibold">
            Open market
          </Link>
        </div>
      )}
    </Card>
  );
}
