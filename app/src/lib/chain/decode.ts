/** Anchor-decoded accounts → plain UI types (bigint amounts, string addresses). */
import { PRICE_SCALE, priceYes, type Side } from "@percsmarket/sdk";
import { PublicKey } from "@solana/web3.js";

type Any = any; // Anchor's decoded account types are untyped JSON-ish objects
const big = (v: Any): bigint => BigInt(v?.toString?.() ?? 0);
const key = (o: Any): string => Object.keys(o ?? {})[0] ?? "";
const isSet = (k: PublicKey) => !k.equals(PublicKey.default);

export type MarketStatus = "trading" | "expired" | "proposed" | "disputed" | "resolved";
export type Outcome = "yes" | "no" | "invalid";

export interface FeedSpec {
  feedId: string;
  strike: bigint;
  expo: number;
  cmp: "gt" | "gte" | "lt" | "lte";
}

export interface MarketView {
  address: string;
  creator: string;
  questionUri: string;
  kind: "feed" | "creator";
  feed: FeedSpec | null;
  expiry: number;
  tauRamp: bigint;
  tauCut: bigint;
  status: MarketStatus;
  outcome: Outcome | null;
  rYes: bigint;
  rNo: bigint;
  /** AMM spot price of YES. */
  spot: bigint;
  /** TWAP mark of YES (what PnL uses). */
  mark: bigint;
  feeBps: bigint;
  oiYes: bigint;
  oiNo: bigint;
  lpShares: bigint;
  yesMint: string;
  noMint: string;
  proposedAt: number;
  resolvedAt: number;
  creatorBond: bigint;
  disputer: string | null;
  correlationTag: string;
}

export function marketView(address: PublicKey | string, m: Any): MarketView {
  const kind = key(m.kind) as "feed" | "creator";
  const f = m.kind?.feed;
  const rYes = big(m.rYes);
  const rNo = big(m.rNo);
  const disputer = m.disputer as PublicKey;
  const tag = Buffer.from(m.correlationTag ?? []).toString("hex");
  return {
    address: address.toString(),
    creator: m.creator.toBase58(),
    questionUri: m.questionUri,
    kind,
    feed: f
      ? { feedId: Buffer.from(f.feedId).toString("hex"), strike: big(f.strike), expo: Number(f.expo), cmp: key(f.cmp) as FeedSpec["cmp"] }
      : null,
    expiry: Number(m.expiry),
    tauRamp: big(m.tauRamp),
    tauCut: big(m.tauCut),
    status: key(m.status) as MarketStatus,
    outcome: m.outcome ? (key(m.outcome) as Outcome) : null,
    rYes,
    rNo,
    spot: rYes + rNo > 0n ? priceYes({ rYes, rNo }) : PRICE_SCALE / 2n,
    mark: big(m.markPrice),
    feeBps: BigInt(m.ammFeeBps),
    oiYes: big(m.oiYes),
    oiNo: big(m.oiNo),
    lpShares: big(m.lpShares),
    yesMint: m.yesMint.toBase58(),
    noMint: m.noMint.toBase58(),
    proposedAt: Number(m.proposedAt),
    resolvedAt: Number(m.resolvedAt),
    creatorBond: big(m.creatorBond),
    disputer: disputer && isSet(disputer) ? disputer.toBase58() : null,
    correlationTag: /^0+$/.test(tag) ? "" : tag,
  };
}

export interface PositionView {
  address: string;
  market: string;
  side: Side;
  shares: bigint;
  entry: bigint;
  openNotional: bigint;
  openedAt: number;
}

export const positionView = (address: PublicKey, p: Any): PositionView => ({
  address: address.toBase58(),
  market: p.market.toBase58(),
  side: key(p.side) as Side,
  shares: big(p.shares),
  entry: big(p.entryPrice),
  openNotional: big(p.openNotional),
  openedAt: Number(p.openedAt),
});

export type PledgeView = { kind: "token"; market: string; side: Side } | { kind: "parlay"; ticket: string };

export interface MarginView {
  address: string;
  usdc: bigint;
  debt: bigint;
  positions: string[];
  pledges: PledgeView[];
  overLeveredSince: number;
}

export function marginView(address: PublicKey, m: Any): MarginView {
  const pledges: PledgeView[] = [];
  for (const p of m.pledges as Any[]) {
    if (p.token) pledges.push({ kind: "token", market: p.token.market.toBase58(), side: key(p.token.side) as Side });
    else if (p.parlay) pledges.push({ kind: "parlay", ticket: p.parlay.ticket.toBase58() });
  }
  return {
    address: address.toBase58(),
    usdc: big(m.usdcBalance),
    debt: big(m.debt),
    positions: (m.positions as PublicKey[]).filter(isSet).map((k) => k.toBase58()),
    pledges,
    overLeveredSince: Number(m.overLeveredSince),
  };
}

export type TicketStatus = "open" | "lost" | "won" | "cashedOut" | "claimed";
export type LegStateName = "open" | "won" | "lost" | "void";

export interface TicketView {
  address: string;
  owner: string;
  stake: bigint;
  potentialPayout: bigint;
  status: TicketStatus;
  pledgedTo: string | null;
  legs: Array<{ market: string; side: Side; entry: bigint; state: LegStateName }>;
}

export const ticketView = (address: PublicKey, t: Any): TicketView => ({
  address: address.toBase58(),
  owner: t.owner.toBase58(),
  stake: big(t.stake),
  potentialPayout: big(t.potentialPayout),
  status: key(t.status) as TicketStatus,
  pledgedTo: t.pledgedTo ? t.pledgedTo.toBase58() : null,
  legs: (t.legs as Any[]).slice(0, t.legCount).map((l) => ({ market: l.market.toBase58(), side: key(l.side) as Side, entry: big(l.entryPrice), state: key(l.state) as LegStateName })),
});
