/** Market launch, AMM, complete sets and the TWAP manipulation bound (§5, §6, §15). */
import { beforeAll, describe, expect, test } from "bun:test";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { SystemProgram } from "@solana/web3.js";
import { pda } from "@percsmarket/sdk/pda";
import { priceYes } from "@percsmarket/sdk";
import { ASSOCIATED_TOKEN_PROGRAM_ID } from "../src/flows";
import { Env, FAST, USDC, big, bn, hasProgram } from "../src/harness";

describe.skipIf(!hasProgram)("market + AMM", () => {
  let env: Env;
  beforeAll(async () => {
    env = new Env();
    await env.init(FAST);
  });

  async function launch(seed = 1_000n * USDC) {
    const creator = env.user();
    const pass = await env.registerHuman(creator);
    const { market } = await env.createMarket(creator, pass, { seed });
    return { creator, pass, market };
  }

  test("create_market takes bond + seed, starts at 0.5", async () => {
    const creator = env.user();
    const pass = await env.registerHuman(creator);
    const before = env.tokenBalance(env.ata(env.usdcMint, creator.publicKey));
    const { market } = await env.createMarket(creator, pass);
    const m = env.fetch("market", market);
    expect(big(m.markPrice)).toBe(500_000n);
    expect(big(m.rYes)).toBe(1_000n * USDC);
    expect(before - env.tokenBalance(env.ata(env.usdcMint, creator.publicKey))).toBe(1_050n * USDC);
    expect(env.tokenBalance(pda.marketUsdc(market))).toBe(1_050n * USDC);
    expect(env.fetch("humanPass", pass).openMarketsCount).toBe(1);
  });

  test("a wallet without its own HumanPass cannot launch", async () => {
    const { pass } = await launch();
    expect(env.createMarket(env.user(), pass)).rejects.toThrow();
  });

  test("expiry must clear ramp + cutoff + minimum window", async () => {
    const creator = env.user();
    const pass = await env.registerHuman(creator);
    expect(env.createMarket(creator, pass, { expiryIn: 3_600 })).rejects.toThrow(/ExpiryTooSoon|0x17/);
  });

  test("buy mints tokens and moves the price; the pool invariant never drops", async () => {
    const { market } = await launch();
    const trader = env.user();
    const k0 = big(env.fetch("market", market).rYes) * big(env.fetch("market", market).rNo);
    await env.buy(trader, market, "yes", 100n * USDC);
    const m = env.fetch("market", market);
    const yes = env.tokenBalance(env.ata(pda.yesMint(market), trader.publicKey));
    expect(yes).toBeGreaterThan(99n * USDC);
    expect(priceYes({ rYes: big(m.rYes), rNo: big(m.rNo) })).toBeGreaterThan(500_000n);
    expect(big(m.rYes) * big(m.rNo)).toBeGreaterThanOrEqual(k0);
    expect(big(m.lpFees)).toBe(1n * USDC);
  });

  test("selling back returns less than was paid", async () => {
    const { market } = await launch();
    const trader = env.user(1_000n * USDC);
    await env.buy(trader, market, "no", 200n * USDC);
    const shares = env.tokenBalance(env.ata(pda.noMint(market), trader.publicKey));
    await env.sell(trader, market, "no", shares);
    const usdc = env.tokenBalance(env.ata(env.usdcMint, trader.publicKey));
    expect(usdc).toBeLessThan(1_000n * USDC);
    expect(usdc).toBeGreaterThan(995n * USDC);
  });

  test("complete sets: 1 USDC ⇄ 1 YES + 1 NO", async () => {
    const { market } = await launch();
    const owner = env.user(500n * USDC);
    const accounts = {
      owner: owner.publicKey,
      config: pda.config(),
      market,
      yesMint: pda.yesMint(market),
      noMint: pda.noMint(market),
      marketUsdc: pda.marketUsdc(market),
      ownerUsdc: env.ata(env.usdcMint, owner.publicKey),
      ownerYes: env.ata(pda.yesMint(market), owner.publicKey),
      ownerNo: env.ata(pda.noMint(market), owner.publicKey),
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    };
    await env.run(env.m.mintSet(bn(100n * USDC)).accountsStrict(accounts), [owner]);
    expect(env.tokenBalance(accounts.ownerYes)).toBe(100n * USDC);
    expect(env.tokenBalance(accounts.ownerNo)).toBe(100n * USDC);
    await env.run(env.m.redeemSet(bn(100n * USDC)).accountsStrict(accounts), [owner]);
    expect(env.tokenBalance(accounts.ownerUsdc)).toBe(500n * USDC);
  });

  test("TWAP manipulation: one huge trade moves the mark at most max_dev per update", async () => {
    const { market } = await launch();
    const whale = env.user(1_000_000n * USDC);
    await env.buy(whale, market, "yes", 50_000n * USDC); // spot → ~99%
    const spot = priceYes({ rYes: big(env.fetch("market", market).rYes), rNo: big(env.fetch("market", market).rNo) });
    expect(spot).toBeGreaterThan(990_000n);
    let last = 500_000n;
    for (let i = 0; i < 5; i++) {
      env.warp(120); // > twap_window: the whole window sees the pinned spot
      await env.updateTwap(market);
      const mark = big(env.fetch("market", market).markPrice);
      expect(mark - last).toBeLessThanOrEqual((last * 200n) / 10_000n);
      expect(mark).toBeGreaterThan(last);
      last = mark;
    }
    expect(last).toBeLessThan(560_000n); // five updates ≈ +10%, nowhere near spot
  });

  test("LPs earn fees pro rata and the creator's seed is locked until resolution", async () => {
    const { creator, market } = await launch();
    const lp = env.user(1_000n * USDC);
    const liq = (who: typeof lp) => ({
      owner: who.publicKey,
      config: pda.config(),
      market,
      marketLp: pda.marketLp(market, who.publicKey),
      yesMint: pda.yesMint(market),
      noMint: pda.noMint(market),
      marketUsdc: pda.marketUsdc(market),
      ownerUsdc: env.ata(env.usdcMint, who.publicKey),
      ownerYes: env.ata(pda.yesMint(market), who.publicKey),
      ownerNo: env.ata(pda.noMint(market), who.publicKey),
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    });
    await env.run(env.m.addLiquidity(bn(1_000n * USDC)).accountsStrict(liq(lp)), [lp]);
    await env.buy(env.user(), market, "yes", 400n * USDC); // 4 USDC fee, half to each LP
    const shares = big(env.fetch("marketLp", pda.marketLp(market, lp.publicKey)).shares);
    await env.run(env.m.removeLiquidity(bn(shares)).accountsStrict(liq(lp)), [lp]);
    const fees = env.tokenBalance(env.ata(env.usdcMint, lp.publicKey));
    expect(fees).toBeGreaterThanOrEqual(1_999_999n);
    expect(fees).toBeLessThanOrEqual(2n * USDC);
    expect(env.run(env.m.removeLiquidity(bn(1n)).accountsStrict(liq(creator)), [creator])).rejects.toThrow();
  });
});
