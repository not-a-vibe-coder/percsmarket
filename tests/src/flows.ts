/** Margin, perp and parlay flows on top of the harness. */
import { ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Keypair, PublicKey, SystemProgram, type AccountMeta } from "@solana/web3.js";
import { pda } from "@percsmarket/sdk/pda";
import { bn, type Env } from "./harness";

const ro = (pubkey: PublicKey): AccountMeta => ({ pubkey, isSigner: false, isWritable: false });
const rw = (pubkey: PublicKey): AccountMeta => ({ pubkey, isSigner: false, isWritable: true });

/**
 * remaining_accounts for a health check, in program order:
 * positions → their markets → token-pledge markets → pledged tickets → their leg markets.
 */
export function healthAccounts(env: Env, owner: PublicKey, extraPositions: Array<{ position: PublicKey; market: PublicKey }> = []): AccountMeta[] {
  const marginKey = pda.margin(owner);
  const m = env.fetch("marginAccount", marginKey);
  const slots: PublicKey[] = (m.positions as PublicKey[]).filter((k) => !k.equals(PublicKey.default));
  const positions: AccountMeta[] = [];
  const markets: AccountMeta[] = [];
  for (const key of slots) {
    const extra = extraPositions.find((e) => e.position.equals(key));
    const market = extra ? extra.market : (env.fetch("perpPosition", key).market as PublicKey);
    positions.push(rw(key));
    markets.push(rw(market));
  }
  const pledgeMarkets: AccountMeta[] = [];
  const tickets: AccountMeta[] = [];
  const legMarkets: AccountMeta[] = [];
  for (const p of m.pledges) {
    if (p.token) pledgeMarkets.push(ro(p.token.market));
  }
  for (const p of m.pledges) {
    if (p.parlay) {
      tickets.push(rw(p.parlay.ticket));
      const t = env.fetch("parlayTicket", p.parlay.ticket);
      for (const leg of t.legs.slice(0, t.legCount)) legMarkets.push(ro(leg.market));
    }
  }
  return [...positions, ...markets, ...pledgeMarkets, ...tickets, ...legMarkets];
}

export async function openMargin(env: Env, owner: Keypair, deposit: bigint) {
  await env.run(env.m.openMarginAccount().accountsStrict({ owner: owner.publicKey, margin: pda.margin(owner.publicKey), systemProgram: SystemProgram.programId }), [owner]);
  if (deposit > 0n) await depositMargin(env, owner, deposit);
}

export async function depositMargin(env: Env, owner: Keypair, amount: bigint) {
  await env.run(
    env.m.deposit(bn(amount)).accountsStrict({
      owner: owner.publicKey,
      config: pda.config(),
      margin: pda.margin(owner.publicKey),
      collateralUsdc: pda.collateralUsdc(),
      vaultUsdc: pda.vaultUsdc(),
      ownerUsdc: env.ata(env.usdcMint, owner.publicKey),
      tokenProgram: TOKEN_PROGRAM_ID,
    }),
    [owner],
  );
}

export async function withdrawMargin(env: Env, owner: Keypair, amount: bigint) {
  await env.run(
    env.m
      .withdraw(bn(amount))
      .accountsStrict({
        owner: owner.publicKey,
        config: pda.config(),
        margin: pda.margin(owner.publicKey),
        collateralUsdc: pda.collateralUsdc(),
        ownerUsdc: env.ata(env.usdcMint, owner.publicKey),
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .remainingAccounts(healthAccounts(env, owner.publicKey)),
    [owner],
  );
}

export async function openPosition(env: Env, owner: Keypair, market: PublicKey, side: "yes" | "no", notional: bigint) {
  const margin = pda.margin(owner.publicKey);
  const position = pda.position(margin, market, side);
  // a brand-new position goes into the first free slot, so include it in the health set
  const m = env.fetch("marginAccount", margin);
  const known = (m.positions as PublicKey[]).some((k) => k.equals(position));
  let remaining: AccountMeta[];
  if (known) remaining = healthAccounts(env, owner.publicKey);
  else {
    const slots = [...(m.positions as PublicKey[])];
    slots[slots.findIndex((k) => k.equals(PublicKey.default))] = position;
    const live = slots.filter((k) => !k.equals(PublicKey.default));
    const base = healthAccounts(env, owner.publicKey);
    const n = live.length - 1; // existing positions in `base`
    const tail = base.slice(2 * n);
    const pos: AccountMeta[] = [];
    const mkts: AccountMeta[] = [];
    for (const k of live) {
      pos.push(rw(k));
      mkts.push(rw(k.equals(position) ? market : env.fetch("perpPosition", k).market));
    }
    remaining = [...pos, ...mkts, ...tail];
  }
  await env.run(
    env.m
      .openPosition({ [side]: {} }, bn(notional))
      .accountsStrict({
        owner: owner.publicKey,
        config: pda.config(),
        margin,
        market,
        position,
        vault: pda.vault(),
        vaultUsdc: pda.vaultUsdc(),
        collateralUsdc: pda.collateralUsdc(),
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .remainingAccounts(remaining),
    [owner],
  );
  return position;
}

const settleAccounts = () => ({ vault: pda.vault(), vaultUsdc: pda.vaultUsdc(), collateralUsdc: pda.collateralUsdc(), tokenProgram: TOKEN_PROGRAM_ID });

export async function closePosition(env: Env, owner: Keypair, position: PublicKey) {
  const p = env.fetch("perpPosition", position);
  await env.run(
    env.m
      .closePosition()
      .accountsStrict({ owner: owner.publicKey, config: pda.config(), margin: pda.margin(owner.publicKey), market: p.market, position, ...settleAccounts() })
      .remainingAccounts(healthAccounts(env, owner.publicKey)),
    [owner],
  );
}

function keeperClose(env: Env, owner: PublicKey, position: PublicKey) {
  const p = env.fetch("perpPosition", position);
  return { config: pda.config(), margin: pda.margin(owner), owner, market: p.market, position, ...settleAccounts() };
}

export async function liquidate(env: Env, keeper: Keypair, owner: PublicKey, position: PublicKey) {
  await env.run(
    env.m
      .liquidate()
      .accountsStrict({ keeper: keeper.publicKey, close: keeperClose(env, owner, position), keeperUsdc: env.ata(env.usdcMint, keeper.publicKey), insuranceUsdc: pda.insuranceUsdc() })
      .remainingAccounts(healthAccounts(env, owner)),
    [keeper],
  );
}

export async function deleverage(env: Env, keeper: Keypair, owner: PublicKey, position: PublicKey) {
  await env.run(env.m.deleverage().accountsStrict(keeperClose(env, owner, position)).remainingAccounts(healthAccounts(env, owner)), [keeper]);
}

export async function settlePosition(env: Env, keeper: Keypair, owner: PublicKey, position: PublicKey) {
  await env.run(env.m.settlePosition().accountsStrict(keeperClose(env, owner, position)).remainingAccounts([]), [keeper]);
}

export async function pledgeTokens(env: Env, owner: Keypair, market: PublicKey, side: "yes" | "no", amount: bigint) {
  const mint = side === "yes" ? pda.yesMint(market) : pda.noMint(market);
  const margin = pda.margin(owner.publicKey);
  await env.run(
    env.m.pledgeTokens({ [side]: {} }, bn(amount)).accountsStrict({
      owner: owner.publicKey,
      config: pda.config(),
      margin,
      market,
      outcomeMint: mint,
      escrow: pda.escrow(margin, mint),
      ownerTokens: env.ata(mint, owner.publicKey),
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    }),
    [owner],
  );
}

export async function placeParlay(env: Env, owner: Keypair, legs: Array<{ market: PublicKey; side: "yes" | "no" }>, stake: bigint, nonce = Math.floor(Math.random() * 1e9)) {
  const ticket = pda.parlay(owner.publicKey, nonce);
  await env.run(
    env.m
      .placeParlay(bn(nonce), bn(stake), legs.map((l) => ({ side: { [l.side]: {} } })))
      .accountsStrict({
        owner: owner.publicKey,
        config: pda.config(),
        ticket,
        vault: pda.vault(),
        vaultUsdc: pda.vaultUsdc(),
        ownerUsdc: env.ata(env.usdcMint, owner.publicKey),
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .remainingAccounts(legs.map((l) => rw(l.market))),
    [owner],
  );
  return ticket;
}

function payoutAccounts(env: Env, owner: PublicKey, ticket: PublicKey) {
  return { owner, config: pda.config(), ticket, vault: pda.vault(), vaultUsdc: pda.vaultUsdc(), ownerUsdc: env.ata(env.usdcMint, owner), tokenProgram: TOKEN_PROGRAM_ID };
}

export async function cashOut(env: Env, owner: Keypair, ticket: PublicKey) {
  const t = env.fetch("parlayTicket", ticket);
  await env.run(
    env.m.cashOutParlay(bn(0)).accountsStrict(payoutAccounts(env, owner.publicKey, ticket)).remainingAccounts(t.legs.slice(0, t.legCount).map((l: any) => ro(l.market))),
    [owner],
  );
}

export async function settleLeg(env: Env, ticket: PublicKey, index: number) {
  const t = env.fetch("parlayTicket", ticket);
  await env.run(env.m.settleParlayLeg(index).accountsStrict({ ticket, market: t.legs[index].market, vault: pda.vault() }), [env.admin]);
}

export async function claim(env: Env, owner: Keypair, ticket: PublicKey) {
  await env.run(env.m.claimParlay().accountsStrict(payoutAccounts(env, owner.publicKey, ticket)), [owner]);
}

export async function pledgeParlay(env: Env, owner: Keypair, ticket: PublicKey) {
  await env.run(env.m.pledgeParlay().accountsStrict({ owner: owner.publicKey, config: pda.config(), margin: pda.margin(owner.publicKey), ticket }), [owner]);
}

export { ASSOCIATED_TOKEN_PROGRAM_ID, ro, rw };

export async function liquidatePledgeTokens(env: Env, keeper: Keypair, owner: PublicKey, market: PublicKey, side: "yes" | "no") {
  const margin = pda.margin(owner);
  const mint = side === "yes" ? pda.yesMint(market) : pda.noMint(market);
  await env.run(
    env.m
      .liquidatePledgeTokens()
      .accountsStrict({
        keeper: keeper.publicKey,
        config: pda.config(),
        margin,
        market,
        twap: pda.twap(market),
        outcomeMint: mint,
        escrow: pda.escrow(margin, mint),
        marketUsdc: pda.marketUsdc(market),
        vaultUsdc: pda.vaultUsdc(),
        collateralUsdc: pda.collateralUsdc(),
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .remainingAccounts(healthAccounts(env, owner).map((a) => (a.pubkey.equals(market) ? { ...a, isWritable: true } : a))),
    [keeper],
  );
}

export async function liquidatePledgeParlay(env: Env, keeper: Keypair, owner: PublicKey, ticket: PublicKey) {
  const t = env.fetch("parlayTicket", ticket);
  await env.run(
    env.m
      .liquidatePledgeParlay()
      .accountsStrict({
        keeper: keeper.publicKey,
        config: pda.config(),
        margin: pda.margin(owner),
        ticket,
        vault: pda.vault(),
        vaultUsdc: pda.vaultUsdc(),
        collateralUsdc: pda.collateralUsdc(),
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .remainingAccounts([...healthAccounts(env, owner), ...t.legs.slice(0, t.legCount).map((l: any) => ro(l.market))]),
    [keeper],
  );
}

export async function coverShortfall(env: Env, keeper: Keypair, owner: PublicKey) {
  await env.run(
    env.m.coverShortfall().accountsStrict({
      keeper: keeper.publicKey,
      margin: pda.margin(owner),
      insurance: pda.insurance(),
      insuranceUsdc: pda.insuranceUsdc(),
      vaultUsdc: pda.vaultUsdc(),
      tokenProgram: TOKEN_PROGRAM_ID,
    }),
    [keeper],
  );
}
