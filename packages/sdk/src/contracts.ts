/** Stable off-chain contract shared by the indexer, verifier, keeper and UI. */
export type ApiError = { error: { code: string; message: string } };

export type MarketSummary = {
  address: string;
  creator: string;
  questionUri: string;
  kind: "feed" | "creator";
  expiry: number;
  status: "trading" | "expired" | "proposed" | "disputed" | "resolved";
  markPrice: string;
  yesMint: string;
  noMint: string;
  outcome: "yes" | "no" | "invalid" | null;
  updatedAt: string;
};

export type Candle = {
  time: number;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string;
  trades: number;
};

export type IndexedEvent<T = Record<string, unknown>> = {
  signature: string;
  slot: number;
  blockTime: number | null;
  eventIndex: number;
  name: string;
  data: T;
};

export type VerifyRequest = {
  proof: unknown;
  merkle_root: string;
  nullifier_hash: string;
  verification_level: string;
  wallet: string;
};

export type VerifyResponse = { signature: string; message: string; valid_until: number };
