/**
 * Job kind → instruction. Every crank here is permissionless: the program
 * re-checks eligibility, so a wrong or early job only costs a failed tx.
 */
import { AnchorProvider, Program, Wallet, type Idl } from "@coral-xyz/anchor";
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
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
};

export async function executeJob(k: Keeper, job: Job) {
  const run = handlers[job.kind];
  if (!run) throw new Error(`no handler for ${job.kind} (resolve_feed_market needs a posted Pyth update first)`);
  await run(k, new PublicKey(job.target));
}
