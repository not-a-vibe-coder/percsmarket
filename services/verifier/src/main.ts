import { Hono } from "hono";
import { cors } from "hono/cors";
import { createPrivateKey, sign } from "node:crypto";
import type { VerifyRequest } from "@percsmarket/sdk";
import { originMatcher, parseOrigins } from "@percsmarket/sdk/cors";

/** "0x" + 64 lowercase hex digits, or null if the value isn't a 32-byte hex number. */
export function canonicalNullifier(value: string): string | null {
  const hex = value.trim().toLowerCase().replace(/^0x/, "");
  if (!/^[0-9a-f]{1,64}$/.test(hex)) return null;
  return `0x${hex.padStart(64, "0")}`;
}

export const app = new Hono();
app.use("/*", cors({ origin: originMatcher(parseOrigins(Bun.env.CORS_ORIGIN)), allowMethods:["GET","POST"], allowHeaders:["content-type"] }));
app.get("/health", c => c.json({ok:true,service:"verifier"}));

app.post("/verify", async c => {
  const verifyUrl=Bun.env.WORLD_ID_VERIFY_URL;
  const appId=Bun.env.WORLD_APP_ID;
  const action=Bun.env.WORLD_ACTION ?? "percsmarket-creator";
  const keyPem=Bun.env.VERIFIER_PRIVATE_KEY;
  const expectedPubkey=Bun.env.VERIFIER_PUBLIC_KEY;
  if (!verifyUrl || !appId || !keyPem || !expectedPubkey) return c.json({error:{code:"NOT_CONFIGURED",message:"Verifier is not configured"}},503);

  let body: VerifyRequest;
  try { body=await c.req.json<VerifyRequest>(); } catch { return c.json({error:{code:"INVALID_BODY",message:"Expected JSON body"}},400); }
  if (!body.wallet || !body.nullifier_hash || !body.merkle_root || !body.verification_level || !body.proof) return c.json({error:{code:"INVALID_PROOF",message:"Missing proof fields"}},400);

  const cloudResponse=await fetch(verifyUrl,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({
    nullifier_hash:body.nullifier_hash,merkle_root:body.merkle_root,proof:body.proof,verification_level:body.verification_level,
    action,signal:body.wallet,app_id:appId,
  })});
  const cloudResult=await cloudResponse.json().catch(()=>null) as {success?:boolean;detail?:unknown}|null;
  if (!cloudResponse.ok || !cloudResult?.success) return c.json({error:{code:"PROOF_REJECTED",message:"World ID proof could not be verified"}},401);

  const validUntil=Math.floor(Date.now()/1000)+Number(Bun.env.ATTESTATION_TTL_SECONDS ?? 300);
  // Canonical bytes: UTF-8 "wallet:0x<64 lowercase hex>:valid_until". register_human rebuilds exactly
  // this string from the 32-byte nullifier, so the hash is zero-padded here.
  const nullifier=canonicalNullifier(body.nullifier_hash);
  if (!nullifier) return c.json({error:{code:"INVALID_PROOF",message:"nullifier_hash must be a 32-byte hex value"}},400);
  const message=`${body.wallet}:${nullifier}:${validUntil}`;
  const signature=sign(null,Buffer.from(message,"utf8"),createPrivateKey(keyPem)).toString("base64");
  return c.json({signature,message,nullifier_hash:nullifier,valid_until:validUntil,verifier_pubkey:expectedPubkey});
});

app.onError((err,c)=>{console.error(err);return c.json({error:{code:"INTERNAL",message:"Internal server error"}},500);});
export default {port:Number(Bun.env.VERIFIER_PORT ?? Bun.env.PORT ?? 8788),fetch:app.fetch};
