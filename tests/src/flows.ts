/** Margin, perp and parlay flows: thin wrappers that send SDK-client instructions. */
import { ASSOCIATED_TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Keypair, PublicKey, type AccountMeta } from "@solana/web3.js";
import type { Env } from "./harness";

const ro = (pubkey: PublicKey): AccountMeta => ({ pubkey, isSigner: false, isWritable: false });
const rw = (pubkey: PublicKey): AccountMeta => ({ pubkey, isSigner: false, isWritable: true });

export const healthAccounts = (env: Env, owner: PublicKey) => env.client.healthAccounts(owner);

export async function openMargin(env: Env, owner: Keypair, deposit: bigint) {
  await env.exec(env.client.openMarginAccount(owner.publicKey), [owner]);
  if (deposit > 0n) await depositMargin(env, owner, deposit);
}

export const depositMargin = (env: Env, owner: Keypair, amount: bigint) => env.exec(env.client.deposit(owner.publicKey, amount), [owner]);
export const withdrawMargin = (env: Env, owner: Keypair, amount: bigint) => env.exec(env.client.withdraw(owner.publicKey, amount), [owner]);

export async function openPosition(env: Env, owner: Keypair, market: PublicKey, side: "yes" | "no", notional: bigint) {
  const { ixs, position } = await env.client.openPosition(owner.publicKey, market, side, notional);
  await env.exec(ixs, [owner]);
  return position;
}

export const closePosition = (env: Env, owner: Keypair, position: PublicKey) => env.exec(env.client.closePosition(owner.publicKey, position), [owner]);
export const liquidate = (env: Env, keeper: Keypair, owner: PublicKey, position: PublicKey) =>
  env.exec(env.client.liquidate(keeper.publicKey, owner, position), [keeper]);
export const deleverage = (env: Env, keeper: Keypair, owner: PublicKey, position: PublicKey) => env.exec(env.client.deleverage(owner, position), [keeper]);
export const settlePosition = (env: Env, keeper: Keypair, owner: PublicKey, position: PublicKey) => env.exec(env.client.settlePosition(owner, position), [keeper]);
export const pledgeTokens = (env: Env, owner: Keypair, market: PublicKey, side: "yes" | "no", amount: bigint) =>
  env.exec(env.client.pledgeTokens(owner.publicKey, market, side, amount), [owner]);

export async function placeParlay(env: Env, owner: Keypair, legs: Array<{ market: PublicKey; side: "yes" | "no" }>, stake: bigint) {
  const { ixs, ticket } = await env.client.placeParlay(owner.publicKey, legs, stake);
  await env.exec(ixs, [owner]);
  return ticket;
}

export const cashOut = (env: Env, owner: Keypair, ticket: PublicKey) => env.exec(env.client.cashOutParlay(owner.publicKey, ticket), [owner]);
export const settleLeg = (env: Env, ticket: PublicKey, index: number) => env.exec(env.client.settleParlayLeg(ticket, index), [env.admin]);
export const claim = (env: Env, owner: Keypair, ticket: PublicKey) => env.exec(env.client.claimParlay(owner.publicKey, ticket), [owner]);
export const pledgeParlay = (env: Env, owner: Keypair, ticket: PublicKey) => env.exec(env.client.pledgeParlay(owner.publicKey, ticket), [owner]);
export const liquidatePledgeTokens = (env: Env, keeper: Keypair, owner: PublicKey, market: PublicKey, side: "yes" | "no") =>
  env.exec(env.client.liquidatePledgeTokens(keeper.publicKey, owner, market, side), [keeper]);
export const liquidatePledgeParlay = (env: Env, keeper: Keypair, owner: PublicKey, ticket: PublicKey) =>
  env.exec(env.client.liquidatePledgeParlay(keeper.publicKey, owner, ticket), [keeper]);
export const coverShortfall = (env: Env, keeper: Keypair, owner: PublicKey) => env.exec(env.client.coverShortfall(keeper.publicKey, owner), [keeper]);

export { ASSOCIATED_TOKEN_PROGRAM_ID, ro, rw };
