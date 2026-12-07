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

export type VerifyResponse = {
  /** base64 ed25519 signature over `message`. */
  signature: string;
  /** UTF-8 `wallet:0x<64 hex>:valid_until`, the exact bytes register_human checks. */
  message: string;
  /** Canonical nullifier (0x + 64 lowercase hex); its bytes seed the HumanPass PDA. */
  nullifier_hash: string;
  valid_until: number;
  verifier_pubkey: string;
};
