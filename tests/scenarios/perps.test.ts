/** §7 leveraged positions and §15 "no bad debt at resolution". */
import { beforeAll, describe, expect, test } from "bun:test";
import { pda } from "@percsmarket/sdk/pda";
import { closePosition, deleverage, liquidate, openMargin, openPosition, settlePosition, withdrawMargin } from "../src/flows";
import { Env, FAST, USDC, big, hasProgram } from "../src/harness";

describe.skipIf(!hasProgram)("leveraged positions", () => {
  let env: Env;
  beforeAll(async () => {
    env = new Env();
    await env.init(FAST);
    await env.vaultDeposit(env.user(1_000_000n * USDC), 1_000_000n * USDC);
  });

  async function launch(seed = 100_000n * USDC) {
    const creator = env.user(seed + 1_000n * USDC);
    const pass = await env.registerHuman(creator);
    const { market, expiry } = await env.createMarket(creator, pass, { seed });
    return { creator, market, expiry };
  }

  /** Walk the mark with NO buys + TWAP cranks (≤ 2% per update). */
  async function pushMarkDown(market: any, steps: number) {
    const whale = env.user(10_000_000n * USDC);
    await env.buy(whale, market, "no", 500_000n * USDC);
    for (let i = 0; i < steps; i++) {
      env.warp(61);
      await env.updateTwap(market);
    }
  }

  test("near-10x opens (the entry spread counts against margin); anything above the cap is rejected", async () => {
    const { market } = await launch();
    const trader = env.user();
    await openMargin(env, trader, 100n * USDC);
    expect(openPosition(env, trader, market, "yes", 1_100n * USDC)).rejects.toThrow();
    // exactly 10x fails: the 0.3% spread is an instant loss, leaving equity just under IM
    expect(openPosition(env, trader, market, "yes", 1_000n * USDC)).rejects.toThrow(/ExceedsLeverageCap/);
    const pos = await openPosition(env, trader, market, "yes", 930n * USDC);
    const p = env.fetch("perpPosition", pos);
    expect(big(p.entryPrice)).toBe(503_000n); // mark 0.5 + 0.3% spread
    expect(big(env.fetch("market", market).oiYes)).toBe(930n * USDC);
  });

  test("withdrawing below initial margin is blocked; closing realizes PnL", async () => {
    const { market } = await launch();
    const trader = env.user(1_000n * USDC);
    await openMargin(env, trader, 200n * USDC);
    const pos = await openPosition(env, trader, market, "yes", 1_000n * USDC);
    expect(withdrawMargin(env, trader, 150n * USDC)).rejects.toThrow();
    await closePosition(env, trader, pos);
    expect(env.exists(pos)).toBe(false);
    const m = env.fetch("marginAccount", pda.margin(trader.publicKey));
    // closed at mark 0.5 after entering at 0.503: lost the spread
    expect(big(m.usdcBalance)).toBeLessThan(200n * USDC);
    expect(big(m.usdcBalance)).toBeGreaterThan(193n * USDC);
    expect(big(env.fetch("market", market).oiYes)).toBe(0n);
    await withdrawMargin(env, trader, big(m.usdcBalance));
  });

  test("the cap decays: positions are over-levered on the ramp and deleveraged after the grace period", async () => {
    const { market, expiry } = await launch();
    const trader = env.user();
    await openMargin(env, trader, 100n * USDC);
    const pos = await openPosition(env, trader, market, "yes", 900n * USDC);
    const keeper = env.user(0n);
    // healthy now: deleverage refuses
    expect(deleverage(env, keeper, trader.publicKey, pos)).rejects.toThrow();
    // 3% into the ramp: IM ≈ 12.7% (> equity ≈ 94.6 on ~895 notional) but MM ≈ 7.9%: over-levered, not liquidatable
    const risk = env.fetch("config", pda.config()).risk;
    env.warp(expiry - env.now() - Number(risk.tauCut) - Number(risk.tauRamp) + Math.floor(Number(risk.tauRamp) * 0.03));
    await deleverage(env, keeper, trader.publicKey, pos); // stamps the grace clock
    expect(env.exists(pos)).toBe(true);
    expect(deleverage(env, keeper, trader.publicKey, pos)).rejects.toThrow(); // still in grace
    env.warp(Number(risk.deleverGrace) + 1);
    await deleverage(env, keeper, trader.publicKey, pos);
    expect(env.exists(pos)).toBe(false);
    expect(big(env.fetch("marginAccount", pda.margin(trader.publicKey)).overLeveredSince)).toBe(0n);
  });

  test("liquidation closes at mark and pays the keeper its share of the penalty", async () => {
    const { market } = await launch(20_000n * USDC);
    const trader = env.user();
    await openMargin(env, trader, 100n * USDC);
    const pos = await openPosition(env, trader, market, "yes", 900n * USDC);
    const keeper = env.user(0n);
    expect(liquidate(env, keeper, trader.publicKey, pos)).rejects.toThrow();
    await pushMarkDown(market, 3); // mark ~0.47: ~-6% on 1,790 shares ≈ -54 → equity ≈ 46 < MM? not yet
    let liquidated = false;
    for (let i = 0; i < 6 && !liquidated; i++) {
      try {
        await liquidate(env, keeper, trader.publicKey, pos);
        liquidated = true;
      } catch {
        env.warp(61);
        await env.updateTwap(market);
      }
    }
    expect(liquidated).toBe(true);
    expect(env.exists(pos)).toBe(false);
    expect(env.tokenBalance(env.ata(env.usdcMint, keeper.publicKey))).toBeGreaterThan(0n);
    expect(big(env.fetch("marginAccount", pda.margin(trader.publicKey)).debt)).toBe(0n);
  });

  test("no bad debt at resolution: a max-leverage position stepped through the ramp ends fully collateralized", async () => {
    const { creator, market, expiry } = await launch();
    const trader = env.user();
    await openMargin(env, trader, 100n * USDC);
    const pos = await openPosition(env, trader, market, "yes", 930n * USDC);
    const keeper = env.user(0n);
    const vaultBefore = env.tokenBalance(pda.vaultUsdc());
    const risk = env.fetch("config", pda.config()).risk;
    // walk through the ramp while the keeper does its job
    const rampStart = expiry - Number(risk.tauCut) - Number(risk.tauRamp);
    env.warp(rampStart - env.now());
    while (env.now() < expiry - Number(risk.tauCut) && env.exists(pos)) {
      env.warp(Number(risk.deleverGrace) + 1);
      try {
        await deleverage(env, keeper, trader.publicKey, pos);
      } catch {
        try {
          await liquidate(env, keeper, trader.publicKey, pos);
        } catch {}
      }
    }
    // the market resolves against the trader
    if (env.exists(pos)) {
      await env.resolveCreator(creator, market, "no");
      await settlePosition(env, keeper, trader.publicKey, pos);
    }
    const m = env.fetch("marginAccount", pda.margin(trader.publicKey));
    expect(big(m.debt)).toBe(0n);
    // the vault never paid out more than the trader's margin covered
    expect(env.tokenBalance(pda.vaultUsdc())).toBeGreaterThanOrEqual(vaultBefore);
  });
});
