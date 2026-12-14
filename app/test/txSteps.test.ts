import { describe, expect, test } from "bun:test";
import { Keypair, SystemProgram, type TransactionInstruction } from "@solana/web3.js";
import { fitsOneTx, packSteps, stepLabel } from "../src/lib/chain/txSize";

const ix = (n: number): TransactionInstruction => ({ ...SystemProgram.transfer({ fromPubkey: Keypair.generate().publicKey, toPubkey: Keypair.generate().publicKey, lamports: n }) });
const ixs = (k: number) => Array.from({ length: k }, (_, i) => ix(i + 1));
/** Fake size rule: at most 4 instructions per transaction. */
const fits4 = (x: TransactionInstruction[]) => x.length <= 4;

describe("packSteps", () => {
  test("everything in one transaction when it fits", () => {
    const s = packSteps([{ name: "Creator pass", ixs: ixs(2) }, { name: "Create market", ixs: ixs(1) }, { name: "Set opening odds", ixs: ixs(1) }], fits4);
    expect(s.map((x) => x.names)).toEqual([["Creator pass", "Create market", "Set opening odds"]]);
    expect(stepLabel(s[0]!, 0, 1)).toBe("Creator pass + Create market + Set opening odds");
  });
  test("splits at group boundaries, in order, never inside a group", () => {
    const s = packSteps([{ name: "Creator pass", ixs: ixs(2) }, { name: "Create market", ixs: ixs(2) }, { name: "Set opening odds", ixs: ixs(1) }], fits4);
    expect(s.map((x) => x.names)).toEqual([["Creator pass", "Create market"], ["Set opening odds"]]);
    expect(s.map((x) => x.ixs.length)).toEqual([4, 1]);
    expect(stepLabel(s[1]!, 1, 2)).toBe("Set opening odds (2/2)");
  });
  test("empty groups are dropped", () => {
    expect(packSteps([{ name: "Creator pass", ixs: [] }, { name: "Create market", ixs: ixs(1) }], fits4).map((x) => x.names)).toEqual([["Create market"]]);
  });
  test("real size check rejects oversized transactions", () => {
    const payer = Keypair.generate().publicKey;
    expect(fitsOneTx(payer, ixs(2))).toBe(true);
    expect(fitsOneTx(payer, ixs(40))).toBe(false);
  });
});
