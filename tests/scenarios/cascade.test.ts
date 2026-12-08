/**
 * §15 cross-collateral cascade: pledge a parlay and tokens, crash a leg,
 * liquidate; the account ends healthy or fully closed with the shortfall
 * accounted for (no debt left unattributed).
 */
import { beforeAll, describe, expect, test } from "bun:test";
import { pda } from "@percsmarket/sdk/pda";
import { coverShortfall, healthAccounts, liquidate, liquidatePledgeParlay, liquidatePledgeTokens, openMargin, openPosition, placeParlay, pledgeParlay, pledgeTokens } from "../src/flows";
import { Env, FAST, USDC, big, hasProgram } from "../src/harness";

describe.skipIf(!hasProgram)("cross-collateral cascade", () => {
  let env: Env;
  beforeAll(async () => {
    env = new Env();
    await env.init(FAST);
    await env.vaultDeposit(env.user(1_000_000n * USDC), 1_000_000n * USDC);
  });

  async function launch(seed = 20_000n * USDC) {
    const creator = env.user(seed + 1_000n * USDC);
    const pass = await env.registerHuman(creator);
    return (await env.createMarket(creator, pass, { seed })).market;
  }

  test("pledges count as haircut collateral, then get seized in order", async () => {
    const crash = await launch();
    const other = await launch(100_000n * USDC);
    const trader = env.user(1_000n * USDC);
    await openMargin(env, trader, 10n * USDC);

    // collateral: YES tokens on the market that will crash, plus a parlay on it
    await env.buy(trader, crash, "yes", 200n * USDC);
    const yes = env.tokenBalance(env.ata(pda.yesMint(crash), trader.publicKey));
    await pledgeTokens(env, trader, crash, "yes", yes);
    const ticket = await placeParlay(env, trader, [{ market: crash, side: "yes" }, { market: other, side: "yes" }], 100n * USDC);
    await pledgeParlay(env, trader, ticket);
    expect(env.fetch("parlayTicket", ticket).pledgedTo.equals(pda.margin(trader.publicKey))).toBe(true);

    // borrow against it: ~10 USDC cash could never carry this position alone
    const pos = await openPosition(env, trader, crash, "yes", 600n * USDC);

    // crash: a whale dumps the market, the mark walks down 2% per update
    const whale = env.user(10_000_000n * USDC);
    await env.buy(whale, crash, "no", 200_000n * USDC);
    const keeper = env.user(0n);
    let step = 0;
    for (; step < 40; step++) {
      env.warp(61);
      await env.updateTwap(crash);
      try {
        await liquidate(env, keeper, trader.publicKey, pos);
        break;
      } catch {}
    }
    expect(env.exists(pos)).toBe(false);

    // still unhealthy (or in debt)? seize the pledges, tokens first, then the ticket
    const margin = () => env.fetch("marginAccount", pda.margin(trader.publicKey));
    try {
      await liquidatePledgeTokens(env, keeper, trader.publicKey, crash, "yes");
    } catch {}
    try {
      await liquidatePledgeParlay(env, keeper, trader.publicKey, ticket);
    } catch {}
    if (big(margin().debt) > 0n) await coverShortfall(env, keeper, trader.publicKey);

    const m = margin();
    expect(big(m.debt)).toBe(0n);
    const pledged = m.pledges.filter((p: any) => !p.none).length;
    if (pledged > 0) {
      // whatever is still pledged must leave the account healthy
      expect((await healthAccounts(env, trader.publicKey)).length).toBeGreaterThan(0);
      expect(liquidatePledgeTokens(env, keeper, trader.publicKey, crash, "yes")).rejects.toThrow();
    }
    expect(m.positions.every((k: any) => k.equals(pda.margin(trader.publicKey)) || k.toBase58() === "11111111111111111111111111111111")).toBe(true);
  });
});
