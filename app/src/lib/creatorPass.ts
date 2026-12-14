/** Open-mode creator pass: the verifier signs a wallet-bound attestation that register_human accepts. */
import type { VerifyResponse } from "@percsmarket/sdk";
import { ENV } from "./env";

export async function requestCreatorPass(wallet: string): Promise<VerifyResponse> {
  const res = await fetch(`${ENV.verifierUrl}/pass`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ wallet }),
    signal: AbortSignal.timeout(30_000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.error?.message ?? `Couldn't get a creator pass (verifier error ${res.status})`);
  return json as VerifyResponse;
}
