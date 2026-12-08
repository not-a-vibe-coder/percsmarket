/** §15 Resolution paths: feed checks, creator propose/dispute/arbitrate bonds, invalid at ½. */
import { beforeAll, describe, expect, test } from "bun:test";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Keypair } from "@solana/web3.js";
import { pda } from "@percsmarket/sdk/pda";
import { Env, FAST, USDC, big, bn, hasProgram } from "../src/harness";

describe.skipIf(!hasProgram)("resolution", () => {
  let env: Env;
  beforeAll(async () => {
    env = new Env();
    await env.init(FAST);
  });

  async function launch(kind?: any) {
    const creator = env.user();
    const pass = await env.registerHuman(creator);
    const { market, expiry } = await env.createMarket(creator, pass, { kind });
    return { creator, pass, market, expiry };
  }


  test("creator proposes, nobody disputes: resolved, bond back, winners redeem 1:1", async () => {
    const { creator, pass, market } = await launch();
    const yes = env.user(1_000n * USDC);
    const no = env.user(1_000n * USDC);
    await env.buy(yes, market, "yes", 100n * USDC);
    await env.buy(no, market, "no", 100n * USDC);
    const creatorBefore = env.tokenBalance(env.ata(env.usdcMint, creator.publicKey));
    await env.resolveCreator(creator, market, "yes");
    const m = env.fetch("market", market);
    expect("resolved" in m.status).toBe(true);
    expect(env.tokenBalance(env.ata(env.usdcMint, creator.publicKey)) - creatorBefore).toBe(50n * USDC);
    expect(env.fetch("humanPass", pass).openMarketsCount).toBe(0);
    for (const who of [yes, no]) {
      env.fundUsdc(who.publicKey, 0n);
      const y = env.tokenBalance(env.ata(pda.yesMint(market), who.publicKey));
      const n = env.tokenBalance(env.ata(pda.noMint(market), who.publicKey));
      await env.exec(env.client.redeem(who.publicKey, market, y, n), [who]);
    }
    expect(env.tokenBalance(env.ata(env.usdcMint, yes.publicKey))).toBeGreaterThan(150n * USDC);
    expect(env.tokenBalance(env.ata(env.usdcMint, no.publicKey))).toBe(0n);
  });

  test("dispute → arbiter sides with the disputer: bonds move minus the insurance cut", async () => {
    const { creator, market } = await launch();
    env.warp(Number(env.fetch("market", market).expiry) - env.now() + 1);
    await env.run(env.m.proposeOutcome({ yes: {} }).accountsStrict({ creator: creator.publicKey, config: pda.config(), market }), [creator]);
    const disputer = env.user(100n * USDC);
    await env.run(
      env.m.disputeOutcome().accountsStrict({
        disputer: disputer.publicKey,
        config: pda.config(),
        market,
        marketUsdc: pda.marketUsdc(market),
        disputerUsdc: env.ata(env.usdcMint, disputer.publicKey),
        tokenProgram: TOKEN_PROGRAM_ID,
      }),
      [disputer],
    );
    expect("disputed" in env.fetch("market", market).status).toBe(true);
    const insuranceBefore = env.tokenBalance(pda.insuranceUsdc());
    const accounts = { arbiter: env.arbiter.publicKey, config: pda.config(), resolve: env.resolveAccounts(market), disputerUsdc: env.ata(env.usdcMint, disputer.publicKey) };
    expect(env.run(env.m.arbitrate({ no: {} }).accountsStrict({ ...accounts, arbiter: disputer.publicKey }), [disputer])).rejects.toThrow();
    await env.run(env.m.arbitrate({ no: {} }).accountsStrict(accounts), [env.arbiter]);
    // disputer: own 50 back + creator's 50 minus 10%
    expect(env.tokenBalance(env.ata(env.usdcMint, disputer.publicKey))).toBe(145n * USDC);
    expect(env.tokenBalance(pda.insuranceUsdc()) - insuranceBefore).toBe(5n * USDC);
    expect(env.fetch("market", market).outcome).toEqual({ no: {} });
  });

  test("creator never proposes: Invalid, bond slashed, every token redeems at ½", async () => {
    const { market } = await launch();
    const holder = env.user(1_000n * USDC);
    await env.buy(holder, market, "yes", 100n * USDC);
    const yes = env.tokenBalance(env.ata(pda.yesMint(market), holder.publicKey));
    const risk = env.fetch("config", pda.config()).risk;
    env.warp(Number(env.fetch("market", market).expiry) - env.now() + Number(risk.proposeWindow) + 1);
    const insuranceBefore = env.tokenBalance(pda.insuranceUsdc());
    await env.run(env.m.finalizeMarket().accountsStrict({ config: pda.config(), resolve: env.resolveAccounts(market) }), [env.admin]);
    expect(env.fetch("market", market).outcome).toEqual({ invalid: {} });
    expect(env.tokenBalance(pda.insuranceUsdc()) - insuranceBefore).toBe(50n * USDC);
    env.fundUsdc(holder.publicKey, 0n);
    await env.exec(env.client.redeem(holder.publicKey, market, yes, 0n), [holder]);
    expect(env.tokenBalance(env.ata(env.usdcMint, holder.publicKey))).toBe(yes / 2n);
  });

  test("finalize before the windows close is rejected", async () => {
    const { market } = await launch();
    expect(env.run(env.m.finalizeMarket().accountsStrict({ config: pda.config(), resolve: env.resolveAccounts(market) }), [env.admin])).rejects.toThrow();
  });

  describe("feed markets", () => {
    const feedId = new Uint8Array(32).fill(7);
    const kind = { feed: { feedId: Array.from(feedId), strike: bn(300_00000000n), expo: -8, cmp: { gt: {} } } };

    async function resolveWith(market: any, update: Keypair) {
      await env.run(env.m.resolveFeedMarket().accountsStrict({ config: pda.config(), resolve: env.resolveAccounts(market), priceUpdate: update.publicKey }), [env.admin]);
    }

    test("wrong feed, stale update, unverified update and wide confidence are rejected; a good one resolves", async () => {
      const { market, expiry } = await launch(kind);
      env.warp(expiry - env.now() + 5);
      const u = Keypair.generate();
      env.setPriceUpdate(u.publicKey, new Uint8Array(32).fill(9), 310_00000000n, 1_000_000n, -8, expiry + 2);
      expect(resolveWith(market, u)).rejects.toThrow();
      env.setPriceUpdate(u.publicKey, feedId, 310_00000000n, 1_000_000n, -8, expiry + 3_600);
      expect(resolveWith(market, u)).rejects.toThrow();
      env.setPriceUpdate(u.publicKey, feedId, 310_00000000n, 1_000_000n, -8, expiry + 2, false);
      expect(resolveWith(market, u)).rejects.toThrow();
      env.setPriceUpdate(u.publicKey, feedId, 310_00000000n, 10_00000000n, -8, expiry + 2);
      expect(resolveWith(market, u)).rejects.toThrow();
      env.setPriceUpdate(u.publicKey, feedId, 310_00000000n, 1_000_000n, -8, expiry + 2);
      await resolveWith(market, u);
      expect(env.fetch("market", market).outcome).toEqual({ yes: {} });
    });

    test("no valid update before the propose window ends: anyone finalizes Invalid and the creator keeps the bond", async () => {
      const { creator, market, expiry } = await launch(kind);
      const holder = env.user(1_000n * USDC);
      await env.buy(holder, market, "yes", 100n * USDC);
      const risk = env.fetch("config", pda.config()).risk;
      env.warp(expiry - env.now() + 10);
      // too early: the keeper still has time to post an update
      expect(env.exec(env.client.finalizeMarket(market), [env.admin])).rejects.toThrow(/WindowOpen/);
      env.warp(Number(risk.proposeWindow));
      const before = env.tokenBalance(env.ata(env.usdcMint, creator.publicKey));
      await env.exec(env.client.finalizeMarket(market), [env.admin]);
      expect(env.fetch("market", market).outcome).toEqual({ invalid: {} });
      expect(env.tokenBalance(env.ata(env.usdcMint, creator.publicKey)) - before).toBe(50n * USDC);
      const yes = env.tokenBalance(env.ata(pda.yesMint(market), holder.publicKey));
      env.fundUsdc(holder.publicKey, 0n);
      await env.exec(env.client.redeem(holder.publicKey, market, yes, 0n), [holder]);
      expect(env.tokenBalance(env.ata(env.usdcMint, holder.publicKey))).toBe(yes / 2n);
    });

    test("an update owned by another program is rejected", async () => {
      const { market, expiry } = await launch(kind);
      env.warp(expiry - env.now() + 5);
      const u = Keypair.generate();
      env.setPriceUpdate(u.publicKey, feedId, 310_00000000n, 1_000_000n, -8, expiry + 2);
      const acc = env.account(u.publicKey)!;
      env.setAccount(u.publicKey, { ...acc, owner: Keypair.generate().publicKey });
      expect(resolveWith(market, u)).rejects.toThrow();
    });
  });

  test("redeem before resolution is rejected", async () => {
    const { market } = await launch();
    const holder = env.user();
    await env.buy(holder, market, "yes", 10n * USDC);
    expect(env.exec(env.client.redeem(holder.publicKey, market, 1n, 0n), [holder])).rejects.toThrow();
    expect(big(env.fetch("market", market).creatorBond)).toBe(50n * USDC);
  });
});
