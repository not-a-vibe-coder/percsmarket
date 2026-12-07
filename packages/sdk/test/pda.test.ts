import { expect, test } from "bun:test";
import { PublicKey } from "@solana/web3.js";
import { nullifierBytes, pda } from "../src/pda";

test("nullifier bytes are zero-padded big-endian", () => {
  const b = nullifierBytes("0xab");
  expect(b.length).toBe(32);
  expect(b[31]).toBe(0xab);
  expect(b[0]).toBe(0);
});

test("per-owner and per-side PDAs are distinct and stable", () => {
  const a = new PublicKey(new Uint8Array(32).fill(1));
  const m = pda.market(a, 7);
  expect(pda.market(a, 7).equals(m)).toBe(true);
  expect(pda.market(a, 8).equals(m)).toBe(false);
  const margin = pda.margin(a);
  expect(pda.position(margin, m, "yes").equals(pda.position(margin, m, "no"))).toBe(false);
});
