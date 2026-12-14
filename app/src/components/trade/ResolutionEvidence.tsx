"use client";

/** CoinGecko price at (or first after) expiry and the outcome it implies, for proposers and disputers. */
import { CgCredit } from "@/components/app/CgCredit";
import { useEffect, useState } from "react";
import type { CgReference } from "@percsmarket/sdk";
import { cg } from "@/lib/coingecko/browser";
import { usdPrice } from "@/lib/coingecko/format";
import { impliedOutcome } from "@/lib/coingecko/marketRef";
import type { PriceAt } from "@/lib/coingecko/types";

const CMP = { gt: ">", gte: "≥", lt: "<", lte: "≤" } as const;
const utc = (ts: number) => new Date(ts * 1000).toISOString().replace("T", " ").slice(0, 19) + " UTC";

export type Evidence = { state: "loading" } | { state: "missing"; message: string } | { state: "ok"; point: PriceAt; outcome: "yes" | "no" };

export function useResolutionEvidence(ref: CgReference | null, expiry: number, enabled: boolean): Evidence | null {
  const [ev, setEv] = useState<Evidence | null>(null);
  const key = ref ? `${ref.kind}:${ref.kind === "coin" ? ref.id : ref.pool}:${expiry}` : "";
  useEffect(() => {
    if (!ref || !enabled) return setEv(null);
    let live = true;
    let done = false;
    const load = () =>
      cg
        .priceAt(ref, expiry)
        .then((point) => {
          if (!live) return;
          done = true;
          setEv({ state: "ok", point, outcome: impliedOutcome(point.priceUsd, ref.strike, ref.cmp) });
        })
        .catch((e: Error) => live && setEv({ state: "missing", message: e.message }));
    setEv({ state: "loading" });
    load();
    // until a data point exists, look again every minute
    const t = setInterval(() => !done && load(), 60_000);
    return () => {
      live = false;
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled]);
  return ev;
}

export function ResolutionEvidence({ ev, reference, proposed }: { ev: Evidence; reference: CgReference; proposed?: string | null }) {
  return (
    <div className="mb-4 rounded-2xl border border-white/10 bg-black/20 p-4 text-[13px]">
      <p className="text-[11px] tracking-wide text-white/45 uppercase">CoinGecko price at expiry</p>
      {ev.state === "loading" ? (
        <p className="mt-1 text-white/60">Fetching…</p>
      ) : ev.state === "missing" ? (
        <p className="mt-1 text-white/60">{ev.message} It appears once CoinGecko has a data point after expiry; this checks again every minute.</p>
      ) : (
        <>
          <p className="num mt-1 text-[15px]">
            {usdPrice(ev.point.priceUsd)} {CMP[reference.cmp]} {usdPrice(reference.strike)}?{" "}
            <b className={ev.outcome === "yes" ? "text-yes" : "text-no"}>→ implies {ev.outcome.toUpperCase()}</b>
          </p>
          <p className="num mt-1 text-[11px] text-white/45">
            Data point {utc(ev.point.at)} (expiry {utc(ev.point.target)}) · exact price {ev.point.priceUsd} USD · {ev.point.source}
            {reference.kind === "onchain_token" ? ` · pool ${reference.pool}` : ` · coin ${reference.id}`}
          </p>
          {proposed && proposed !== ev.outcome && proposed !== "invalid" && (
            <p className="mt-2 text-amber">The creator proposed {proposed.toUpperCase()}, which doesn't match this evidence. Consider disputing.</p>
          )}
        </>
      )}
      <CgCredit className="mt-2" />
    </div>
  );
}
