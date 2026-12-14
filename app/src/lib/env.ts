/** Public runtime config (Vercel env). Every value has a devnet default so local dev just works. */
const API_ORIGIN = (process.env.NEXT_PUBLIC_API_URL ?? "https://percsmarket.onrender.com").replace(/\/$/, "");
/** In the browser, go through the same-origin /backend rewrite (next.config.ts). */
const viaProxy = (url: string) => (typeof window !== "undefined" && url.startsWith(API_ORIGIN) ? `/backend${url.slice(API_ORIGIN.length)}` : url);

export const ENV = {
  cluster: (process.env.NEXT_PUBLIC_SOLANA_CLUSTER ?? "devnet") as "devnet" | "mainnet-beta",
  programId: process.env.NEXT_PUBLIC_PERCSMARKET_PROGRAM_ID ?? "AEYmDZPNY6BwtZVJenpfpf3ctjYTGTsviQWNFNLSZqVi",
  usdcMint: process.env.NEXT_PUBLIC_USDC_MINT ?? "F22bM75zDvdiLHBmxsvME1z4ZU88mkcgVJZBxUpEFAyV",
  apiUrl: viaProxy(API_ORIGIN),
  verifierUrl: viaProxy((process.env.NEXT_PUBLIC_VERIFIER_URL ?? `${API_ORIGIN}/verifier`).replace(/\/$/, "")),
  /** "1" brings back the World ID creator-pass flow (the verifier must run CREATOR_PASS_MODE=worldid). Off by default. */
  worldIdPass: process.env.NEXT_PUBLIC_WORLD_ID_PASS === "1",
  worldAppId: process.env.NEXT_PUBLIC_WORLD_APP_ID ?? "",
  worldAction: process.env.NEXT_PUBLIC_WORLD_ACTION ?? "percsmarket-creator",
} as const;

export const explorerTx = (sig: string) => `https://solscan.io/tx/${sig}${ENV.cluster === "devnet" ? "?cluster=devnet" : ""}`;
export const explorerAddress = (a: string) => `https://solscan.io/account/${a}${ENV.cluster === "devnet" ? "?cluster=devnet" : ""}`;
