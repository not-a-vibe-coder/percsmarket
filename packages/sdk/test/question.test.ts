import { describe, expect, test } from "bun:test";
import { canonicalQuestion, parseQuestionUri, questionHash, questionUri, validateQuestion, type QuestionMeta } from "../src/question";

const q: QuestionMeta = { title: "  Will SOL close above $300 on Dec 31? ", category: "crypto", description: "Pyth SOL/USD close.", resolutionSource: "" };

describe("question metadata", () => {
  test("canonical form trims, drops empty fields and sorts keys", () => {
    expect(canonicalQuestion(q)).toBe('{"category":"crypto","description":"Pyth SOL/USD close.","title":"Will SOL close above $300 on Dec 31?"}');
  });

  test("hash ignores key order and whitespace, and the URI fits on chain", async () => {
    const a = await questionHash(q);
    const b = await questionHash({ description: "Pyth SOL/USD close.", category: "crypto", title: "Will SOL close above $300 on Dec 31?" });
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(questionUri(a).length).toBeLessThanOrEqual(128);
    expect(parseQuestionUri(questionUri(a))).toBe(a);
    expect(parseQuestionUri("ipfs://x")).toBeNull();
    expect(parseQuestionUri("percs:q:XYZ")).toBeNull();
  });

  test("validation", () => {
    expect(validateQuestion(q)).toEqual([]);
    expect(validateQuestion({ category: "crypto" })).toContain("title is required");
    expect(validateQuestion({ title: "x", category: "weather" })[0]).toMatch(/category/);
    expect(validateQuestion({ title: "x".repeat(141), category: "sports" })[0]).toMatch(/longer than 140/);
    expect(validateQuestion({ title: "x", category: "sports", imageUrl: "http://a" })).toContain("imageUrl must be https");
    expect(validateQuestion({ title: "x", category: "sports", extra: 1 })).toContain("unknown field: extra");
    expect(() => canonicalQuestion({ title: " ", category: "crypto" })).toThrow();
  });
});
