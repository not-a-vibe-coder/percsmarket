/** BACKEND.md §15 Identity: replayed attestations and reused nullifiers fail. */
import { beforeAll, describe, expect, test } from "bun:test";
import { BN } from "@coral-xyz/anchor";
import { Keypair, SYSVAR_INSTRUCTIONS_PUBKEY, SystemProgram } from "@solana/web3.js";
import { pda } from "@percsmarket/sdk/pda";
import { Env, hasProgram } from "../src/harness";

describe.skipIf(!hasProgram)("identity", () => {
  let env: Env;
  beforeAll(async () => {
    env = new Env();
    await env.init();
  });

  async function attempt(wallet: Keypair, nullifier: Uint8Array, opts: { signer?: Keypair; validUntil?: number } = {}) {
    const validUntil = opts.validUntil ?? env.now() + 300;
    const ix = await env.m
      .registerHuman(Array.from(nullifier), new BN(validUntil))
      .accountsStrict({
        wallet: wallet.publicKey,
        config: pda.config(),
        humanPass: pda.humanPass(Buffer.from(nullifier).toString("hex")),
        instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
        systemProgram: SystemProgram.programId,
      })
      .instruction();
    env.send([env.attestation(wallet.publicKey, nullifier, validUntil, opts.signer), ix], [wallet]);
  }

  test("a verifier attestation creates one HumanPass", async () => {
    const wallet = env.user();
    const pass = await env.registerHuman(wallet);
    const p = env.fetch("humanPass", pass);
    expect(p.wallet.equals(wallet.publicKey)).toBe(true);
    expect(p.openMarketsCount).toBe(0);
  });

  test("replaying the same attestation fails", async () => {
    const wallet = env.user();
    const nullifier = Keypair.generate().publicKey.toBytes();
    await attempt(wallet, nullifier);
    expect(attempt(wallet, nullifier)).rejects.toThrow();
  });

  test("a second wallet with the same nullifier fails", async () => {
    const nullifier = Keypair.generate().publicKey.toBytes();
    await attempt(env.user(), nullifier);
    expect(attempt(env.user(), nullifier)).rejects.toThrow();
  });

  test("an attestation signed by anyone but the verifier fails", async () => {
    expect(attempt(env.user(), Keypair.generate().publicKey.toBytes(), { signer: Keypair.generate() })).rejects.toThrow(/InvalidAttestation|0x17/);
  });

  test("an expired attestation fails", async () => {
    expect(attempt(env.user(), Keypair.generate().publicKey.toBytes(), { validUntil: env.now() - 1 })).rejects.toThrow();
  });

  test("an attestation for another wallet fails", async () => {
    const wallet = env.user();
    const nullifier = Keypair.generate().publicKey.toBytes();
    const validUntil = env.now() + 300;
    const ix = await env.m
      .registerHuman(Array.from(nullifier), new BN(validUntil))
      .accountsStrict({
        wallet: wallet.publicKey,
        config: pda.config(),
        humanPass: pda.humanPass(Buffer.from(nullifier).toString("hex")),
        instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
        systemProgram: SystemProgram.programId,
      })
      .instruction();
    const stolen = env.attestation(env.user().publicKey, nullifier, validUntil);
    expect(() => env.send([stolen, ix], [wallet])).toThrow();
  });
});
