import { describe, expect, test } from "bun:test";
import { CATEGORY_PRIORITY, correlationGroup, correlationTag, tagHex } from "../src/model/category";

// real `categories_details[].id` lists from CoinGecko /coins/{id} (2026-12)
const BONK = ["binance-smart-chain", "solana-ecosystem", "meme-token", "dog-themed-coins", "solana-meme-coins"];
const JUP = ["decentralized-exchange", "decentralized-finance-defi", "decentralized-perpetuals", "solana-ecosystem", "launchpad"];
const RENDER = ["artificial-intelligence", "non-fungible-tokens-nft", "solana-ecosystem", "depin"];
const SOL = ["smart-contract-platform", "solana-ecosystem", "layer-1"];

describe("correlation group from CoinGecko categories", () => {
  test("specific themes win over the broad Solana ecosystem", () => {
    expect(correlationGroup(BONK, { id: "bonk", symbol: "bonk" })).toEqual({ key: "category:meme", label: "Meme", source: "category" });
    expect(correlationGroup(JUP, { id: "jupiter-exchange-solana", symbol: "jup" })?.label).toBe("DeFi");
    expect(correlationGroup(RENDER, { id: "render-token", symbol: "render" })?.label).toBe("AI");
    expect(correlationGroup(SOL, { id: "solana", symbol: "sol" })?.label).toBe("Solana Ecosystem");
  });

  test("priority order is independent of CoinGecko's list order", () => {
    expect(correlationGroup([...BONK].reverse(), null)?.key).toBe("category:meme");
    expect(correlationGroup(["decentralized-finance-defi", "meme-token"], null)?.key).toBe("category:meme");
  });

  test("falls back to the coin id, then the on-chain token", () => {
    expect(correlationGroup(["layer-1"], { id: "some-coin", symbol: "abc" })).toEqual({ key: "coin:some-coin", label: "ABC", source: "coin" });
    expect(correlationGroup(null, null, { mint: "Mint111", symbol: "xyz" })).toEqual({ key: "token:solana:Mint111", label: "XYZ", source: "token" });
    expect(correlationGroup([], null)).toBeNull();
  });

  test("every curated group has a unique key", () => {
    expect(new Set(CATEGORY_PRIORITY.map((g) => g.key)).size).toBe(CATEGORY_PRIORITY.length);
  });
});

describe("correlation tag", () => {
  test("deterministic 32-byte sha256 with a golden value", async () => {
    const a = await correlationTag("category:meme");
    expect(a.length).toBe(32);
    expect(tagHex(a)).toBe("20f45480e753793c4e39cf2f275fc0e58c96436b64da30d0293f8302d72ffe0d");
    expect(tagHex(await correlationTag("category:meme"))).toBe(tagHex(a));
  });

  test("distinct groups get distinct, non-zero tags", async () => {
    const keys = [...CATEGORY_PRIORITY.map((g) => `category:${g.key}`), "coin:bonk", "coin:solana", "token:solana:Mint111"];
    const tags = await Promise.all(keys.map(async (k) => tagHex(await correlationTag(k))));
    expect(new Set(tags).size).toBe(keys.length);
    for (const t of tags) expect(t).not.toBe("0".repeat(64));
  });

  test("empty key is refused", async () => {
    await expect(correlationTag("")).rejects.toThrow();
  });
});
