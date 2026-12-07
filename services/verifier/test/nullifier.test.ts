import { expect, test } from "bun:test";
import { canonicalNullifier } from "../src/main";

test("pads, lowercases and prefixes", () => {
  expect(canonicalNullifier("0xAB")).toBe(`0x${"0".repeat(62)}ab`);
  expect(canonicalNullifier("ab")).toBe(`0x${"0".repeat(62)}ab`);
  expect(canonicalNullifier(`0x${"f".repeat(64)}`)).toBe(`0x${"f".repeat(64)}`);
});

test("rejects non-hex and oversize values", () => {
  expect(canonicalNullifier("0xzz")).toBeNull();
  expect(canonicalNullifier(`0x${"1".repeat(65)}`)).toBeNull();
  expect(canonicalNullifier("")).toBeNull();
});
