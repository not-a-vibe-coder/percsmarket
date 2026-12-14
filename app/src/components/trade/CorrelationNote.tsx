"use client";

/** Shows the CoinGecko category behind a market's on-chain correlation_tag, when it matches. */
import { useEffect, useState } from "react";
import { correlationTag, tagHex } from "@percsmarket/sdk/model";
import type { MarketView } from "@/lib/chain/decode";
import { insightGroup, type CgInsight } from "@/lib/coingecko/useInsight";
import { GroupNote } from "@/components/create/LongTailFields";

export function CorrelationNote({ m, insight }: { m: MarketView; insight: CgInsight | null }) {
  const group = insightGroup(insight);
  const [match, setMatch] = useState<boolean | null>(null);
  useEffect(() => {
    if (!group || !m.correlationTag) return setMatch(null);
    let live = true;
    correlationTag(group.key).then((t) => live && setMatch(tagHex(t) === m.correlationTag));
    return () => {
      live = false;
    };
  }, [group?.key, m.correlationTag]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!m.correlationTag) return null;
  if (match && group) return <GroupNote group={group} />;
  if (match === false) return <p className="text-[12px] text-white/50">Correlation tag set · parlays can&apos;t combine markets that share it</p>;
  return null;
}
