/** §10 parlays and the §15 parlay lifecycle. */
import { beforeAll, describe, expect, test } from "bun:test";
import { cashOutValue, DEFAULT_PARAMS, potentialPayout, type LegInput } from "@percsmarket/sdk";
import { pda } from "@percsmarket/sdk/pda";
import { cashOut, claim, placeParlay, settleLeg } from "../src/flows";
import { Env, FAST, USDC, big, hasProgram } from "../src/harness";

describe.skipIf(!hasProgram)("parlays", () => {
  let env: Env;
  beforeAll(async () => {
    env = new Env();
    await env.init(FAST);
    await env.vaultDeposit(env.user(1_000_000n * USDC), 1_000_000n * USDC);
  });

  async function launch(opts: { expiryIn?: number; tag?: number[] } = {}) {
    const creator = env.user(200_000n * USDC);
    const pass = await env.registerHuman(creator);
    const { market } = await env.createMarket(creator, pass, { seed: 100_000n * USDC, ...opts });
    return { creator, market };
  }

  test("correlation guard: duplicate markets and shared tags are rejected", async () => {
    const tag = Array(32).fill(5);
    const a = await launch({ tag });
    const b = await launch({ tag });
    const bettor = env.user();
    expect(placeParlay(env, bettor, [{ market: a.market, side: "yes" }, { market: a.market, side: "no" }], 10n * USDC)).rejects.toThrow();
    expect(placeParlay(env, bettor, [{ market: a.market, side: "yes" }, { market: b.market, side: "yes" }], 10n * USDC)).rejects.toThrow();
    expect(placeParlay(env, bettor, [{ market: a.market, side: "yes" }], 10n * USDC)).rejects.toThrow();
  });

  test("lifecycle: place → one leg wins → cash out (matches TS math) → place again → a leg loses → claim fails", async () => {
    const first = await launch();
    const later = await launch({ expiryIn: 4 * 3_600 + 9_000 });
    const bettor = env.user(1_000n * USDC);
    const ticket = await placeParlay(env, bettor, [{ market: first.market, side: "yes" }, { market: later.market, side: "yes" }], 100n * USDC);
    let t = env.fetch("parlayTicket", ticket);
    expect(big(t.potentialPayout)).toBe(potentialPayout(100n * USDC, [503_000n, 503_000n], DEFAULT_PARAMS)); // 100 · 0.95 / 0.503²
    const reserved = big(env.fetch("liquidityVault", pda.vault()).reservedPayouts);
    expect(reserved).toBe(big(t.potentialPayout) - 100n * USDC);
    expect(big(env.fetch("market", first.market).parlayExposure)).toBe(reserved);

    await env.resolveCreator(first.creator, first.market, "yes");
    await settleLeg(env, ticket, 0);
    t = env.fetch("parlayTicket", ticket);
    expect(t.legs[0].state).toEqual({ won: {} });
    expect(big(env.fetch("market", first.market).parlayExposure)).toBe(0n);

    // value the ticket with the SDK before cashing out
    const mark = big(env.fetch("market", later.market).markPrice);
    const legs: LegInput[] = [
      { market: "a", side: "yes", entry: big(t.legs[0].entryPrice), state: "won", mark: 1_000_000n },
      { market: "b", side: "yes", entry: big(t.legs[1].entryPrice), state: "open", mark },
    ];
    const expected = cashOutValue(100n * USDC, legs, { ...DEFAULT_PARAMS, maxPayoutPerTicket: big(t.potentialPayout) });
    env.fundUsdc(bettor.publicKey, 0n);
    await cashOut(env, bettor, ticket);
    expect(env.tokenBalance(env.ata(env.usdcMint, bettor.publicKey))).toBe(expected);
    expect(env.fetch("parlayTicket", ticket).status).toEqual({ cashedOut: {} });
    expect(cashOut(env, bettor, ticket)).rejects.toThrow();

    // round two: a leg loses
    const c = await launch();
    const d = await launch({ expiryIn: 4 * 3_600 + 9_000 });
    env.fundUsdc(bettor.publicKey, 100n * USDC);
    const ticket2 = await placeParlay(env, bettor, [{ market: c.market, side: "yes" }, { market: d.market, side: "no" }], 50n * USDC);
    await env.resolveCreator(c.creator, c.market, "no");
    const reservedBefore = big(env.fetch("liquidityVault", pda.vault()).reservedPayouts);
    await settleLeg(env, ticket2, 0);
    expect(env.fetch("parlayTicket", ticket2).status).toEqual({ lost: {} });
    expect(big(env.fetch("liquidityVault", pda.vault()).reservedPayouts)).toBeLessThan(reservedBefore);
    expect(claim(env, bettor, ticket2)).rejects.toThrow();
  });

  test("all legs won (one void): claim pays the payout recomputed without the void leg", async () => {
    const a = await launch();
    const b = await launch();
    const bettor = env.user(100n * USDC);
    const ticket = await placeParlay(env, bettor, [{ market: a.market, side: "yes" }, { market: b.market, side: "no" }], 100n * USDC);
    await env.resolveCreators([
      { creator: a.creator, market: a.market, outcome: "yes" },
      { creator: b.creator, market: b.market, outcome: "invalid" },
    ]);
    expect(claim(env, bettor, ticket)).rejects.toThrow(); // legs not settled yet
    await settleLeg(env, ticket, 0);
    await settleLeg(env, ticket, 1);
    env.fundUsdc(bettor.publicKey, 0n);
    await claim(env, bettor, ticket);
    // 100 · 0.95 / 0.503
    expect(env.tokenBalance(env.ata(env.usdcMint, bettor.publicKey))).toBe(potentialPayout(100n * USDC, [503_000n], DEFAULT_PARAMS));
    expect(claim(env, bettor, ticket)).rejects.toThrow();
  });
});
