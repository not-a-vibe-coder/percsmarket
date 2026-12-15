"use client";

/**
 * "Any Solana token" market creation: search CoinGecko, pick a coin or a
 * Solana token (pinned to one pool), see the live price, pick a strike
 * (suggested from the volatility model or typed), and see the model odds.
 * Produces a creator-resolved question whose resolutionSource carries a
 * CoinGecko v1 reference.
 */
import { useEffect, useMemo, useState } from "react";
import { QUESTION_LIMITS, formatCgReference, formatStrike, type CgReference, type QuestionMeta, type RefCmp } from "@percsmarket/sdk";
import { SECONDS_PER_YEAR, suggestStrikes, type CorrelationGroup } from "@percsmarket/sdk/model";
import { cg } from "@/lib/coingecko/browser";
import type { Prefill } from "@/lib/coingecko/prefill";
import { prob, usdCompact, usdPrice } from "@/lib/coingecko/format";
import type { CoinHit, SearchResult, TokenHit } from "@/lib/coingecko/types";
import { fairProbability, insightGroup, useCgInsight, type CgInsight, type CgSubject } from "@/lib/coingecko/useInsight";
import { useNow } from "@/lib/chain/hooks";
import { AmountInput, Blocked, Skeleton } from "@/components/app/ui";
import { CgCredit } from "@/components/app/CgCredit";

const CMP_LABEL: Record<RefCmp, string> = { gt: "above", gte: "at or above", lt: "below", lte: "at or below" };

export interface LongTailDraft {
  question: QuestionMeta | null;
  blocked: string | null;
  insight: CgInsight | null;
  /** CoinGecko correlation group → on-chain correlation_tag. */
  group?: CorrelationGroup | null;
  /** Model P(YES) at creation (minute resolution), or null when there's no volatility estimate. */
  modelYes?: number | null;
}

type Picked = { subject: CgSubject; label: string; poolLabel: string | null };

export function LongTailFields({ expiryTs, onChange, prefill = null }: { expiryTs: number; onChange: (d: LongTailDraft) => void; prefill?: Prefill | null }) {
  const now = useNow();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchErr, setSearchErr] = useState<string | null>(null);
  const [picked, setPicked] = useState<Picked | null>(() => (prefill ? { subject: prefill.subject, label: prefill.label, poolLabel: null } : null));
  // pre-filled from the trending strip: take the model's 50% strike once volatility loads
  const [autoStrike, setAutoStrike] = useState(!!prefill);
  const [cmp, setCmp] = useState<RefCmp>("gte");
  const [strike, setStrike] = useState("");

  const horizon = Math.max(0, expiryTs - now);
  const insight = useCgInsight(picked?.subject ?? null, horizon);
  const i = insight.data;

  // debounced search
  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) {
      setResults(null);
      setSearchErr(null);
      return;
    }
    const ctl = new AbortController();
    const t = setTimeout(() => {
      setSearching(true);
      cg.search(term, ctl.signal)
        .then((r) => (setResults(r), setSearchErr(null)))
        .catch((e: Error) => e.name !== "AbortError" && setSearchErr(e.message))
        .finally(() => setSearching(false));
    }, 350);
    return () => (clearTimeout(t), ctl.abort());
  }, [query]);

  const strikeNum = Number(strike);
  const tYears = horizon / SECONDS_PER_YEAR;
  const suggestions = useMemo(() => (i?.priceUsd && i.vol ? suggestStrikes(i.priceUsd, i.vol.sigma, tYears) : []), [i?.priceUsd, i?.vol, tYears]);
  useEffect(() => {
    if (!autoStrike || !suggestions.length) return;
    const mid = suggestions.find((x) => x.target === 0.5) ?? suggestions[Math.floor(suggestions.length / 2)]!;
    setStrike(formatStrike(mid.strike));
    setAutoStrike(false);
  }, [autoStrike, suggestions]);
  const model = strikeNum > 0 ? fairProbability(i, strikeNum, cmp, expiryTs, now) : null;

  const nowMin = Math.floor(now / 60) * 60; // the draft (and opening trade) updates once a minute, not every tick
  const draft = useMemo<LongTailDraft>(() => {
    if (!picked) return { question: null, blocked: "Search for a token and pick one.", insight: null };
    if (insight.error && !i) return { question: null, blocked: `CoinGecko: ${insight.error}`, insight: null };
    if (!i) return { question: null, blocked: "Loading CoinGecko data…", insight: null };
    if (i.priceUsd === null) return { question: null, blocked: "CoinGecko has no live price for this token, so it can't be resolved honestly. Pick another.", insight: i };
    if (!(strikeNum > 0) || !Number.isFinite(strikeNum)) return { question: null, blocked: "Pick a suggested strike or type one.", insight: i };
    const s = picked.subject;
    const ref: CgReference =
      s.kind === "coin"
        ? { provider: "coingecko", kind: "coin", id: s.id, cmp, strike: strikeNum }
        : { provider: "coingecko", kind: "onchain_token", network: "solana", address: s.address, pool: s.pool, cmp, strike: strikeNum };
    let source: string;
    try {
      source = formatCgReference(ref);
    } catch (e) {
      return { question: null, blocked: e instanceof Error ? e.message : "Strike can't be stored.", insight: i };
    }
    const k = formatStrike(strikeNum);
    const when = new Date(expiryTs * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC", timeZoneName: "short" });
    const where = s.kind === "coin" ? `the CoinGecko USD price of ${i.symbol} (coin id "${s.id}")` : `the CoinGecko on-chain USD price of ${i.symbol} in pool ${picked.poolLabel ?? i.poolName ?? s.pool} (${s.pool})`;
    const title = `Will ${i.symbol} be ${CMP_LABEL[cmp]} $${k} at ${when}?`;
    if (title.length > QUESTION_LIMITS.title) return { question: null, blocked: "That strike makes the question too long. Use fewer digits.", insight: i };
    return {
      question: {
        title,
        category: "crypto",
        description: `Resolves YES if ${where} is ${CMP_LABEL[cmp]} $${k}, using the first CoinGecko data point at or after expiry (${when}); otherwise NO. The creator proposes the outcome from that price and anyone can dispute it.`,
        resolutionSource: source,
      },
      blocked: null,
      insight: i,
      modelYes: fairProbability(i, strikeNum, cmp, expiryTs, nowMin),
      group: insightGroup(i),
    };
  }, [picked, insight.error, i, strikeNum, cmp, expiryTs, nowMin]);

  useEffect(() => onChange(draft), [draft, onChange]);

  const pickCoin = (c: CoinHit) => (setPicked({ subject: { kind: "coin", id: c.id }, label: `${c.name} · ${c.symbol}`, poolLabel: null }), setStrike(""), setQuery(""), setResults(null));
  const pickToken = (t: TokenHit) =>
    (setPicked({ subject: { kind: "onchain_token", address: t.address, pool: t.pool.address }, label: `${t.name} · ${t.symbol}`, poolLabel: t.pool.name }), setStrike(""), setQuery(""), setResults(null));

  return (
    <div className="mt-4 space-y-4">
      <label className="block text-[12px] text-white/60" data-tour="token-search">
        Token
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={picked ? `${picked.label}. Search to change` : "Search any token: name, symbol or Solana mint"}
          className="mt-1.5 w-full rounded-2xl border border-white/12 bg-black/30 px-4 py-3 text-[15px] text-white outline-none focus:border-white/40"
        />
      </label>
      {searching && <Skeleton className="h-16" />}
      {searchErr && <Blocked>CoinGecko search failed: {searchErr}</Blocked>}
      {results && !searching && <SearchResults r={results} onCoin={pickCoin} onToken={pickToken} />}

      {picked && (
        <div className="rounded-2xl border border-white/10 bg-black/20 p-4">
          {!i ? (
            insight.error ? <Blocked>CoinGecko: {insight.error}</Blocked> : <Skeleton className="h-12" />
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              {i.image && <img src={i.image} alt="" width={28} height={28} className="rounded-full" />}
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-semibold">
                  {i.name} <span className="text-white/50">{i.symbol}</span>
                </p>
                <p className="truncate text-[12px] text-white/50">{picked.subject.kind === "coin" ? `CoinGecko coin · ${picked.subject.id}` : `Priced from pool ${picked.poolLabel ?? i.poolName ?? picked.subject.pool}`}</p>
              </div>
              <div className="text-right">
                <p className="num text-[18px] font-bold">{usdPrice(i.priceUsd)}</p>
                <p className="num text-[11px] text-white/45">live · refreshes every 60s</p>
                <CgCredit />
              </div>
              <GroupNote group={insightGroup(i)} className="w-full" />
            </div>
          )}
        </div>
      )}

      {picked && i && i.priceUsd !== null && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-[12px] text-white/60">
              Resolves YES if price is
              <select value={cmp} onChange={(e) => setCmp(e.target.value as RefCmp)} className="mt-1.5 w-full rounded-2xl border border-white/12 bg-black/30 px-3 py-3 text-[15px] text-white">
                {(Object.keys(CMP_LABEL) as RefCmp[]).map((c) => (
                  <option key={c} value={c}>
                    {CMP_LABEL[c]}
                  </option>
                ))}
              </select>
            </label>
            <AmountInput label="Strike" suffix="USD" value={strike} onChange={setStrike} />
          </div>
          <div data-tour="strikes">
            <p className="mb-2 text-[12px] text-white/60">Suggested strikes (model P(price ≥ strike) at expiry)</p>
            {insight.volLoading ? (
              <Skeleton className="h-9" />
            ) : suggestions.length ? (
              <div className="flex flex-wrap gap-2">
                {suggestions.map((s) => (
                  <button
                    key={s.strike}
                    onClick={() => setStrike(formatStrike(s.strike))}
                    className={`num cursor-pointer rounded-full border px-3 py-1.5 text-[13px] ${strike === formatStrike(s.strike) ? "border-white bg-white text-ink" : "border-white/15 text-white/80 hover:bg-white/10"}`}
                  >
                    {usdPrice(s.strike)} · {prob(s.probAbove)}
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-[13px] text-white/50">{i.volError ?? "No suggestions: volatility unavailable."} Type a strike instead.</p>
            )}
          </div>
          <div className="num flex flex-wrap items-baseline justify-between gap-2 rounded-2xl bg-white/5 px-4 py-3 text-[13px]">
            <span className="text-white/60">Fair odds (volatility model)</span>
            <span className="text-[18px] font-bold">{model === null ? "n/a" : `${prob(model, 1)} YES`}</span>
            <CgCredit className="w-full" />
            <span className="w-full text-[11px] text-white/40">
              {i.vol ? `σ ${(i.vol.sigma * 100).toFixed(0)}% annualized from ${i.vol.returns} ${i.vol.periodSec >= 86_400 ? "daily" : "hourly"} returns · driftless lognormal · a model, not advice` : i.volError ?? "Loading volatility…"}
            </span>
          </div>
        </>
      )}
    </div>
  );
}

function SearchResults({ r, onCoin, onToken }: { r: SearchResult; onCoin: (c: CoinHit) => void; onToken: (t: TokenHit) => void }) {
  if (!r.coins.length && !r.tokens.length) return <p className="text-[13px] text-white/50">No CoinGecko results.</p>;
  return (
    <div className="max-h-80 space-y-3 overflow-y-auto rounded-2xl border border-white/10 bg-black/30 p-2">
      {r.partial && <p className="px-2 text-[12px] text-amber">{r.partial.failed === "coins" ? "Listed coins" : "Solana tokens"} unavailable: {r.partial.message}</p>}
      {r.tokens.length > 0 && (
        <div>
          <p className="px-2 pb-1 text-[11px] tracking-wide text-white/40 uppercase">Solana tokens (on-chain)</p>
          {r.tokens.map((t) => (
            <button key={t.address} onClick={() => onToken(t)} className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-white/8">
              {t.image ? <img src={t.image} alt="" width={22} height={22} className="rounded-full" /> : <span className="size-[22px] rounded-full bg-white/10" />}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-semibold">
                  {t.symbol} <span className="font-normal text-white/50">{t.name}</span>
                </span>
                <span className="num block truncate text-[11px] text-white/40">
                  {t.pool.name} · liq {usdCompact(t.pool.reserveUsd)} · vol 24h {usdCompact(t.pool.volume24hUsd)}
                </span>
              </span>
              <span className="num text-[13px] text-white/80">{usdPrice(t.pool.priceUsd)}</span>
            </button>
          ))}
        </div>
      )}
      <CgCredit className="px-2" />
      {r.coins.length > 0 && (
        <div>
          <p className="px-2 pb-1 text-[11px] tracking-wide text-white/40 uppercase">Listed coins</p>
          {r.coins.map((c) => (
            <button key={c.id} onClick={() => onCoin(c)} className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-white/8">
              {c.thumb ? <img src={c.thumb} alt="" width={22} height={22} className="rounded-full" /> : <span className="size-[22px] rounded-full bg-white/10" />}
              <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">
                {c.symbol} <span className="font-normal text-white/50">{c.name}</span>
              </span>
              {c.marketCapRank !== null && <span className="num text-[12px] text-white/40">#{c.marketCapRank}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** "Category: Meme (CoinGecko) · parlays can't combine two Meme markets" */
export function GroupNote({ group, className = "" }: { group: CorrelationGroup | null; className?: string }) {
  if (!group) return null;
  return (
    <p className={`text-[12px] text-white/60 ${className}`}>
      {group.source === "category" ? (
        <>
          Category: <b className="text-white/85">{group.label}</b> (CoinGecko) · parlays can&apos;t combine two {group.label} markets
        </>
      ) : (
        <>
          Correlation group: <b className="text-white/85">{group.label}</b> (no CoinGecko theme matched) · parlays can&apos;t combine two {group.label} markets
        </>
      )}
    </p>
  );
}
