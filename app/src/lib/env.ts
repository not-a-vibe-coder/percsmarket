/** Public runtime config (Vercel env). Every value has a devnet default so local dev just works. */
export const ENV = {
  cluster: (process.env.NEXT_PUBLIC_SOLANA_CLUSTER ?? "devnet") as "devnet" | "mainnet-beta",
  programId: process.env.NEXT_PUBLIC_PERCSMARKET_PROGRAM_ID ?? "AEYmDZPNY6BwtZVJenpfpf3ctjYTGTsviQWNFNLSZqVi",
  usdcMint: process.env.NEXT_PUBLIC_USDC_MINT ?? "F22bM75zDvdiLHBmxsvME1z4ZU88mkcgVJZBxUpEFAyV",
  apiUrl: (process.env.NEXT_PUBLIC_API_URL ?? "https://percsmarket.onrender.com").replace(/\/$/, ""),
  verifierUrl: (process.env.NEXT_PUBLIC_VERIFIER_URL ?? "https://percsmarket.onrender.com/verifier").replace(/\/$/, ""),
  worldAppId: process.env.NEXT_PUBLIC_WORLD_APP_ID ?? "",
  worldAction: process.env.NEXT_PUBLIC_WORLD_ACTION ?? "percsmarket-creator",
} as const;

export const explorerTx = (sig: string) => `https://solscan.io/tx/${sig}${ENV.cluster === "devnet" ? "?cluster=devnet" : ""}`;
export const explorerAddress = (a: string) => `https://solscan.io/account/${a}${ENV.cluster === "devnet" ? "?cluster=devnet" : ""}`;
