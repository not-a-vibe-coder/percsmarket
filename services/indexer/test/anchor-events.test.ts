import { expect, test } from "bun:test";
import { PublicKey } from "@solana/web3.js";
import { BN } from "@coral-xyz/anchor";

Bun.env.PERCSMARKET_PROGRAM_ID ??= "AEYmDZPNY6BwtZVJenpfpf3ctjYTGTsviQWNFNLSZqVi";
const { jsonValue } = await import("../src/anchor-events");

test("normalizes decoded events for the projections", () => {
  const key = new PublicKey(new Uint8Array(32).fill(3));
  const out = jsonValue({
    mark_price: new BN("620000"),
    side: { yes: {} },
    market: key,
    legs: [{ entry_price: new BN(1), state: { open: {} } }],
    correlation_tag: null,
  });
  expect(out).toEqual({ markPrice: "620000", side: "yes", market: key.toBase58(), legs: [{ entryPrice: "1", state: "open" }], correlationTag: null });
});
