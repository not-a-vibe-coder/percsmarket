/** Read API on the Render service (services/api). */
import type { Candle, QuestionMeta } from "@percsmarket/sdk";
import { ENV } from "./env";

export class ApiError extends Error {
  constructor(public code: string, message: string, public status: number) {
    super(message);
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${ENV.apiUrl}${path}`, { signal: AbortSignal.timeout(30_000), ...init, headers: { "content-type": "application/json", ...init?.headers } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(body?.error?.code ?? "HTTP", body?.error?.message ?? `Request failed (${res.status})`, res.status);
  return body.data as T;
}

export interface StoredQuestion {
  hash: string;
  uri: string;
  body: QuestionMeta;
}

export const api = {
  question: (uri: string) => call<StoredQuestion>(`/api/questions/${encodeURIComponent(uri)}`),
  saveQuestion: (q: QuestionMeta) => call<{ hash: string; uri: string }>(`/api/questions`, { method: "POST", body: JSON.stringify(q) }),
  candles: (market: string, tf: "1m" | "5m" | "15m" | "1h" | "1d" = "5m") => call<Candle[]>(`/api/markets/${market}/candles?tf=${tf}`),
  faucetInfo: () => call<{ address: string; usdcMint: string; usdcPerClaim: string; solPerClaim: string; cooldownHours: number; solBalance: number }>(`/api/faucet`),
  claimFaucet: (wallet: string) => call<{ signature: string; usdc: string; sol: string }>(`/api/faucet`, { method: "POST", body: JSON.stringify({ wallet }) }),
};
