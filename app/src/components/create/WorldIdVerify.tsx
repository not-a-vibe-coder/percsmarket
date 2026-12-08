"use client";

/**
 * One-time World ID verification → creator pass on chain.
 *   1. GET  /verifier/config      → app_id, action, environment
 *   2. POST /verifier/rp-context  → RP-signed context (IDKit 4 requires it)
 *   3. IDKit proof, signal = wallet address
 *   4. POST /verifier/verify      → ed25519 attestation
 *   5. register_human (ed25519 ix + register) → HumanPass PDA
 */
import { useEffect, useState } from "react";
import { IDKitRequestWidget, proofOfHuman, type IDKitResult, type RpContext } from "@worldcoin/idkit";
import type { RpContextResponse, VerifyResponse } from "@percsmarket/sdk";
import { useChain } from "@/lib/chain/ChainProvider";
import { ENV } from "@/lib/env";
import { Blocked, Button } from "@/components/app/ui";

interface WorldConfig {
  app_id: `app_${string}` | null;
  action: string;
  environment: "production" | "staging" | "sandbox";
  enabled: boolean;
}

async function verifierCall<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${ENV.verifierUrl}${path}`, body === undefined ? { signal: AbortSignal.timeout(30_000) } : { signal: AbortSignal.timeout(30_000), method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.error?.message ?? `Verifier error (${res.status})`);
  return json as T;
}

export function WorldIdVerify({ onVerified }: { onVerified: () => void }) {
  const { client, owner, send } = useChain();
  const [cfg, setCfg] = useState<WorldConfig | null>(null);
  const [rp, setRp] = useState<RpContext | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    verifierCall<WorldConfig>("/config").then(setCfg).catch(() => setCfg({ app_id: null, action: "", environment: "production", enabled: false }));
  }, []);

  if (!cfg) return <p className="text-[14px] text-white/50">Checking World ID…</p>;
  if (!cfg.enabled || !cfg.app_id)
    return <Blocked>World ID isn&apos;t configured on the server yet, so new creator passes can&apos;t be issued. Trading, parlays and the vault all work without it.</Blocked>;

  const start = async () => {
    setErr(null);
    setBusy(true);
    try {
      const r = await verifierCall<RpContextResponse>("/rp-context", {});
      setRp({ rp_id: r.rp_id, nonce: r.nonce, created_at: r.created_at, expires_at: r.expires_at, signature: r.signature } as RpContext);
      setOpen(true);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  /** Runs inside the widget: a throw shows as a failure there. */
  const handleVerify = async (result: IDKitResult) => {
    if (!owner) throw new Error("Connect your wallet first.");
    const att = await verifierCall<VerifyResponse>("/verify", { wallet: owner.toBase58(), result });
    await send(await client.registerHuman(owner, att), "Register creator pass");
  };

  return (
    <div>
      <p className="mb-3 text-[14px] text-white/70">
        One human, one creator pass. Verify once with World ID; the pass is written on chain to this wallet.
        {cfg.environment !== "production" && (
          <>
            {" "}
            Testing: when the QR code appears, open{" "}
            <a href="https://simulator.worldcoin.org" target="_blank" rel="noreferrer" className="text-cyan underline-offset-2 hover:underline">
              the World ID simulator
            </a>{" "}
            and scan it there.
          </>
        )}
      </p>
      <Button onClick={start} busy={busy} disabled={!owner}>
        Verify with World ID
      </Button>
      {err && (
        <div className="mt-3">
          <Blocked>{err}</Blocked>
        </div>
      )}
      {rp && (
        <IDKitRequestWidget
          open={open}
          onOpenChange={setOpen}
          app_id={cfg.app_id}
          action={cfg.action}
          rp_context={rp}
          allow_legacy_proofs={false}
          environment={cfg.environment}
          preset={proofOfHuman({ signal: owner?.toBase58() })}
          handleVerify={handleVerify}
          onSuccess={() => {
            setOpen(false);
            onVerified();
          }}
          onError={(code) => setErr(code === "user_rejected" ? "Verification cancelled." : `World ID error: ${code}`)}
        />
      )}
    </div>
  );
}
