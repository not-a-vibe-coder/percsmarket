import { describe, expect, test } from "bun:test";
import { txErrorMessage } from "../src/lib/chain/errors";

describe("txErrorMessage", () => {
  test("on-chain CorrelatedLegs (6014) reads in plain language, by code or by Anchor message", () => {
    const plain = /same correlation group.*two Meme markets.*can't share a ticket/;
    expect(txErrorMessage(new Error("failed: custom program error: 0x177e"))).toMatch(plain);
    expect(txErrorMessage({ message: "Simulation failed", logs: ["Program log: AnchorError occurred. Error Code: CorrelatedLegs. Error Number: 6014. Error Message: Parlay contains correlated legs."] })).toMatch(plain);
  });
  test("other program errors keep their IDL message", () => {
    expect(txErrorMessage(new Error("custom program error: 0x177d"))).not.toMatch(/correlation group/);
  });
});
