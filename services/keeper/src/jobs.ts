/**
 * Job kind → instruction. Every crank here is permissionless: the program
 * re-checks eligibility, so a wrong or early job only costs a failed tx.
 */
import { AnchorProvider, Program, Wallet, type Idl } from "@coral-xyz/anchor";
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { PythSolanaReceiver, getPriceFeedAccountForProgram } from "@pythnetwork/pyth-solana-receiver";
import { PYTH_API_KEY, feedIdHex, planFeedResolution, planSponsored, readPriceUpdate } from "./pyth";
import { pda } from "@percsmarket/sdk/pda";
import type { Pool } from "pg";

export type Job = { id: number; kind: string; target: string; attempts: number };

/** Thrown when a job is fine but should simply run again later. */
export class Reschedule extends Error {
  constructor(public readonly afterSeconds: number) {
    super(`reschedule in ${afterSeconds}s`);
  }
}

export interface Keeper {
  program: Program;
  db: Pool;
  payer: Keypair;
}

export async function createKeeper(db: Pool, connection: Connection, idl: Idl, payer: Keypair): Promise<Keeper> {
  const provider = new AnchorProvider(connection, new Wallet(payer), { commitment: "confirmed" });
  return { program: new Program(idl, provider), db, payer };
}

// The Anchor client is untyped without a generated TS IDL type; keep the `any` in one place.
const acct = (k: Keeper) => k.program.account as any;
const methods = (k: Keeper) => k.program.methods as any;

async function resolveAccounts(k: Keeper, market: PublicKey) {
  const m = await acct(k).market.fetch(market);
  const marketUsdc = m.usdcVault as PublicKey;
  const usdcMint = (await k.program.provider.connection.getParsedAccountInfo(marketUsdc)).value?.data as any;
  const mint = new PublicKey(usdcMint.parsed.info.mint);
  return {
    m,
    resolve: {
      market,
      humanPass: m.humanPass,
      marketUsdc,
      creatorUsdc: getAssociatedTokenAddressSync(mint, m.creator, true),
      insuranceUsdc: pda.insuranceUsdc(),
      tokenProgram: TOKEN_PROGRAM_ID,
    },
  };
}

async function updateTwap(k: Keeper, market: PublicKey) {
  const m = await acct(k).market.fetch(market);
  if (!("trading" in m.status)) return; // stops re-queuing once trading ends
  await methods(k).updateTwap().accountsPartial({ config: pda.config(), market, twap: pda.twap(market) }).rpc();
  const config = await acct(k).config.fetch(pda.config());
  throw new Reschedule(Math.max(15, Math.floor(Number(config.risk.twapWindow) / 4)));
}

async function accrueBorrow(k: Keeper, market: PublicKey) {
  const m = await acct(k).market.fetch(market);
  if (!("trading" in m.status)) return;
  await methods(k).accrueBorrow().accountsPartial({ config: pda.config(), market }).rpc();
  if (Number(m.oiYes) + Number(m.oiNo) > 0) throw new Reschedule(3_600);
}

async function finalizeMarket(k: Keeper, market: PublicKey) {
  const { resolve } = await resolveAccounts(k, market);
  await methods(k).finalizeMarket().accountsPartial({ config: pda.config(), resolve }).rpc();
}

/** Cluster time (what the program's Clock sees), not this machine's clock. */
async function chainNow(k: Keeper) {
  const c = k.program.provider.connection;
  return (await c.getBlockTime(await c.getSlot("confirmed"))) ?? Math.floor(Date.now() / 1000);
}

/**
 * Resolve a feed market (BACKEND.md §11.1), cheapest source first:
 *  1. Pyth's sponsored PriceUpdateV2 account for the feed (free, no API key):
 *     wait for its first refresh at/after expiry and resolve against it;
 *  2. Hermes (needs PYTH_API_KEY): post the update at expiry, fully verified;
 *  3. otherwise finalize Invalid once the propose window has passed (§11.1 backstop).
 */
async function resolveFeedMarket(k: Keeper, market: PublicKey) {
  const { m, resolve } = await resolveAccounts(k, market);
  if (!("trading" in m.status)) return; // already resolved
  const feed = m.kind.feed;
  if (!feed) throw new Error(`${market.toBase58()} is not a feed market`);
  const config = await acct(k).config.fetch(pda.config());
  const risk = { maxPublishLag: Number(config.risk.maxPublishLag), maxConfBps: Number(config.risk.maxConfBps) };
  const expiry = Number(m.expiry);
  const target = { feedId: feedIdHex(feed.feedId), expo: feed.expo as number, expiry };
  const connection = k.program.provider.connection;
  const resolveWith = (priceUpdate: PublicKey) => methods(k).resolveFeedMarket().accountsPartial({ config: pda.config(), resolve, priceUpdate });

  let now = await chainNow(k);
  if (now < expiry) {
    if (expiry - now > 20) throw new Reschedule(expiry - now);
    await Bun.sleep((expiry - now) * 1000);
  }

  // 1. sponsored account
  const sponsored = getPriceFeedAccountForProgram(0, target.feedId);
  for (;;) {
    const info = await connection.getAccountInfo(sponsored, "confirmed");
    now = await chainNow(k);
    const plan = planSponsored(target, risk, now, info ? readPriceUpdate(info.data) : null);
    if (plan.action === "poll") {
      await Bun.sleep(plan.seconds * 1000);
      continue;
    }
    if (plan.action === "resolve") {
      try {
        await resolveWith(sponsored).rpc();
        console.log(`resolved feed market ${market.toBase58()} from sponsored account ${sponsored.toBase58()}`);
        return;
      } catch (e) {
        console.warn(`sponsored resolution of ${market.toBase58()} failed: ${(e as Error).message}`);
      }
    } else console.warn(`feed market ${market.toBase58()}: ${plan.reason}`);
    break;
  }

  // 2. Hermes (paid API key)
  const plan = PYTH_API_KEY ? await planFeedResolution(target, risk, now) : ({ action: "fallback", reason: "no PYTH_API_KEY for Hermes" } as const);
  if (plan.action === "wait") throw new Reschedule(plan.seconds);
  if (plan.action === "fallback") {
    // 3. backstop: Invalid after the propose window
    const after = expiry + Number(config.risk.proposeWindow);
    console.warn(`feed market ${market.toBase58()}: ${plan.reason}; finalizing Invalid after ${new Date(after * 1000).toISOString()}`);
    if (now <= after) throw new Reschedule(after - now + 5);
    await methods(k).finalizeMarket().accountsPartial({ config: pda.config(), resolve }).rpc();
    return;
  }

  const receiver = new PythSolanaReceiver({ connection, wallet: (k.program.provider as AnchorProvider).wallet as any });
  const builder = receiver.newTransactionBuilder({ closeUpdateAccounts: true });
  await builder.addPostPriceUpdates([plan.update.data]);
  await builder.addPriceConsumerInstructions(async (getPriceUpdateAccount) => [
    { instruction: await resolveWith(getPriceUpdateAccount(`0x${plan.update.feedId}`)).instruction(), signers: [] },
  ]);
  const txs = await builder.buildVersionedTransactions({ computeUnitPriceMicroLamports: 50_000, tightComputeBudget: true });
  // in order: init + write + verify the VAA, post the update, resolve, close accounts
  for (const { tx, signers } of txs) {
    tx.sign([k.payer, ...signers]);
    const sig = await connection.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 5 });
    const res = await connection.confirmTransaction(sig, "confirmed");
    if (res.value.err) throw new Error(`feed resolution tx ${sig} failed: ${JSON.stringify(res.value.err)}`);
  }
  console.log(`resolved feed market ${market.toBase58()} via Hermes at ${plan.update.price}e${plan.update.expo} (published ${plan.update.publishTime})`);
}

async function settlePositions(k: Keeper, market: PublicKey) {
  const { rows } = await k.db.query(`select address, margin_account, owner from positions where market=$1 and status='open'`, [market.toBase58()]);
  for (const p of rows) {
    await methods(k)
      .settlePosition()
      .accountsPartial({
        config: pda.config(),
        margin: new PublicKey(p.margin_account),
        owner: new PublicKey(p.owner),
        market,
        position: new PublicKey(p.address),
        vault: pda.vault(),
        vaultUsdc: pda.vaultUsdc(),
        collateralUsdc: pda.collateralUsdc(),
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .rpc();
  }
}

async function settleParlayLegs(k: Keeper, market: PublicKey) {
  const { rows } = await k.db.query(`select ticket, leg_index from parlay_legs where market=$1 and state='open'`, [market.toBase58()]);
  for (const l of rows) {
    await methods(k).settleParlayLeg(l.leg_index).accountsPartial({ ticket: new PublicKey(l.ticket), market, vault: pda.vault() }).rpc();
  }
}

const handlers: Record<string, (k: Keeper, target: PublicKey) => Promise<void>> = {
  update_twap: updateTwap,
  accrue_borrow: accrueBorrow,
  finalize_market: finalizeMarket,
  settle_positions: settlePositions,
  settle_parlay_legs: settleParlayLegs,
  resolve_feed_market: resolveFeedMarket,
};

export async function executeJob(k: Keeper, job: Job) {
  const run = handlers[job.kind];
  if (!run) throw new Error(`no handler for ${job.kind}`);
  await run(k, new PublicKey(job.target));
}
