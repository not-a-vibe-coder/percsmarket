"use client";

/** Open-mode creator pass: one click, the verifier signs, register_human writes the pass to this wallet. */
import { useState } from "react";
import { useChain } from "@/lib/chain/ChainProvider";
import { requestCreatorPass } from "@/lib/creatorPass";
import { Blocked, Button } from "@/components/app/ui";

export function CreatorPass({ onIssued }: { onIssued: () => void }) {
  const { client, owner, send, risk } = useChain();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const get = async () => {
    if (!owner) return;
    setErr(null);
    setBusy(true);
    try {
      const att = await requestCreatorPass(owner.toBase58());
      await send(await client.registerHuman(owner, att), "Get creator pass");
      onIssued();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <p className="mb-3 text-[14px] text-white/70">
        A creator pass is written on chain to this wallet and allows up to {risk.maxOpenMarkets} open markets at a time. It&apos;s free apart from a little SOL for
        rent. Skip this step and <span className="text-white">Launch market</span> gets it in the same signature.
      </p>
      <Button onClick={get} busy={busy} disabled={!owner} tone="ghost">
        Get creator pass
      </Button>
      {err && (
        <div className="mt-3">
          <Blocked>{err}</Blocked>
        </div>
      )}
    </div>
  );
}
