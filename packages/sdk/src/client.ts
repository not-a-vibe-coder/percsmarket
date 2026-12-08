/**
 * Transaction builders for every user-facing instruction (and the admin/keeper
 * ones), with the account lists and remaining_accounts orderings the program
 * expects. Each builder returns the instructions to put in ONE transaction, in
 * order; the caller signs and sends them.
 *
 *   const client = PercsmarketClient.fromConnection(connection, usdcMint);
 *   const ixs = await client.openPosition(wallet, market, "yes", 500_000_000n);
 *   await sendTransaction(new Transaction().add(...ixs), connection);
 */
import { BN, Program, type Idl } from "@coral-xyz/anchor";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import {
  Ed25519Program,
  PublicKey,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  SystemProgram,
  type AccountMeta,
  type Connection,
  type TransactionInstruction,
} from "@solana/web3.js";
import idlJson from "./idl/percsmarket.json";
import { pda, nullifierBytes, type SideName } from "./pda";
import type { VerifyResponse } from "./contracts";

export type OutcomeName = "yes" | "no" | "invalid";
export type CmpName = "gt" | "gte" | "lt" | "lte";
export type MarketKindInput =
  | { creator: true }
  | { feed: { feedId: Uint8Array | number[]; strike: bigint; expo: number; cmp: CmpName } };

/** Account names as they appear in the IDL. */
export type AccountName =
  | "config"
  | "humanPass"
  | "insuranceFund"
  | "liquidityVault"
  | "marginAccount"
  | "market"
  | "marketLp"
  | "marketTwap"
  | "parlayTicket"
  | "perpPosition"
  | "vaultLp";

/** Fetch and decode one account, or null when it doesn't exist. */
export type AccountReader = (name: AccountName, address: PublicKey) => Promise<any | null>;

const bn = (x: bigint | number) => new BN(x.toString());
const ro = (pubkey: PublicKey): AccountMeta => ({ pubkey, isSigner: false, isWritable: false });
const rw = (pubkey: PublicKey): AccountMeta => ({ pubkey, isSigner: false, isWritable: true });
const enumOf = (name: string) => ({ [name]: {} });
const randomNonce = () => BigInt(Math.floor(Math.random() * 2 ** 48));

export const IDL = idlJson as Idl;

/** Changes to apply to the margin account before listing health accounts, mirroring the instruction's own state change. */
export interface HealthEdit {
  /** A position the instruction creates (it fills the first free slot). */
  addPosition?: { position: PublicKey; market: PublicKey };
  /** A pledge the instruction removes before its health check. */
  dropPledge?: { market: PublicKey; side: SideName } | { ticket: PublicKey };
  /** Market accounts the instruction itself writes (marked writable in the list). */
  writable?: PublicKey[];
}

export class PercsmarketClient {
  readonly program: Program;
  readonly usdcMint: PublicKey;
  readonly read: AccountReader;

  constructor(program: Program, usdcMint: PublicKey, reader?: AccountReader) {
    this.program = program;
    this.usdcMint = usdcMint;
    this.read = reader ?? (async (name, address) => (this.program.account as any)[name].fetchNullable(address));
  }

  /** Read-only client: instruction building and account reads need no wallet. */
  static fromConnection(connection: Connection, usdcMint: PublicKey, idl: Idl = IDL) {
    return new PercsmarketClient(new Program(idl, { connection } as any), usdcMint);
  }

  private get m(): any {
    return this.program.methods;
  }

  ata(mint: PublicKey, owner: PublicKey) {
    return getAssociatedTokenAddressSync(mint, owner, true);
  }

  usdc(owner: PublicKey) {
    return this.ata(this.usdcMint, owner);
  }

  /** Create `owner`'s ATA for `mint` if it doesn't exist (no-op otherwise). */
  ensureAta(payer: PublicKey, mint: PublicKey, owner: PublicKey) {
    return createAssociatedTokenAccountIdempotentInstruction(payer, this.ata(mint, owner), owner, mint);
  }

  outcomeMint(market: PublicKey, side: SideName) {
    return side === "yes" ? pda.yesMint(market) : pda.noMint(market);
  }

  // ── reads ────────────────────────────────────────────────────────────────
  config = () => this.read("config", pda.config());
  market = (market: PublicKey) => this.read("market", market);
  marginAccount = (owner: PublicKey) => this.read("marginAccount", pda.margin(owner));
  position = (position: PublicKey) => this.read("perpPosition", position);
  ticket = (ticket: PublicKey) => this.read("parlayTicket", ticket);
  humanPass = (pass: PublicKey) => this.read("humanPass", pass);
  vault = () => this.read("liquidityVault", pda.vault());
  vaultLp = (owner: PublicKey) => this.read("vaultLp", pda.vaultLp(owner));
  marketLp = (market: PublicKey, owner: PublicKey) => this.read("marketLp", pda.marketLp(market, owner));

  private async must(name: AccountName, address: PublicKey) {
    const a = await this.read(name, address);
    if (!a) throw new Error(`${name} ${address.toBase58()} not found`);
    return a;
  }

  // ── health (remaining_accounts) ──────────────────────────────────────────
  /**
   * remaining_accounts for a health check, in program order:
   * positions → their markets → token-pledge markets → pledged tickets → their leg markets.
   * Positions and their markets are writable (the instruction may also hold them mutably).
   */
  async healthAccounts(owner: PublicKey, edit: HealthEdit = {}): Promise<AccountMeta[]> {
    const m = await this.must("marginAccount", pda.margin(owner));
    const slots: PublicKey[] = [...(m.positions as PublicKey[])];
    if (edit.addPosition && !slots.some((k) => k.equals(edit.addPosition!.position))) {
      const free = slots.findIndex((k) => k.equals(PublicKey.default));
      if (free < 0) throw new Error("margin account has no free position slot");
      slots[free] = edit.addPosition.position;
    }
    const live = slots.filter((k) => !k.equals(PublicKey.default));
    const markets = await Promise.all(
      live.map(async (k) =>
        edit.addPosition?.position.equals(k) ? edit.addPosition.market : ((await this.must("perpPosition", k)).market as PublicKey),
      ),
    );

    const drop = edit.dropPledge;
    const pledges = (m.pledges as any[]).filter((p) => {
      if (!drop) return true;
      if ("ticket" in drop) return !(p.parlay && p.parlay.ticket.equals(drop.ticket));
      return !(p.token && p.token.market.equals(drop.market) && Object.keys(p.token.side)[0] === drop.side);
    });
    const tokenMarkets = pledges.filter((p) => p.token).map((p) => p.token.market as PublicKey);
    const tickets = pledges.filter((p) => p.parlay).map((p) => p.parlay.ticket as PublicKey);
    const legMarkets: PublicKey[] = [];
    for (const t of tickets) legMarkets.push(...(await this.legMarkets(t)));

    const writable = edit.writable ?? [];
    const meta = (k: PublicKey) => (writable.some((w) => w.equals(k)) ? rw(k) : ro(k));
    return [...live.map(rw), ...markets.map(rw), ...tokenMarkets.map(meta), ...tickets.map(rw), ...legMarkets.map(meta)];
  }

  async legMarkets(ticket: PublicKey): Promise<PublicKey[]> {
    const t = await this.must("parlayTicket", ticket);
    return (t.legs as any[]).slice(0, t.legCount).map((l) => l.market as PublicKey);
  }

  // ── admin ────────────────────────────────────────────────────────────────
  async initializeConfig(admin: PublicKey, verifier: PublicKey, arbiter: PublicKey) {
    return [
      await this.m
        .initializeConfig(verifier, arbiter)
        .accountsStrict({ admin, config: pda.config(), usdcMint: this.usdcMint, systemProgram: SystemProgram.programId })
        .instruction(),
    ];
  }

  async initializePools(admin: PublicKey) {
    return [
      await this.m
        .initializePools()
        .accountsStrict({
          admin,
          config: pda.config(),
          usdcMint: this.usdcMint,
          vault: pda.vault(),
          vaultUsdc: pda.vaultUsdc(),
          insurance: pda.insurance(),
          insuranceUsdc: pda.insuranceUsdc(),
          collateralUsdc: pda.collateralUsdc(),
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .instruction(),
    ];
  }

  /** Update risk params (merged over the current ones); arbiter/verifier default to the current keys. */
  async updateConfig(admin: PublicKey, risk: Record<string, unknown>, keys: { arbiter?: PublicKey; verifier?: PublicKey } = {}) {
    const c = await this.must("config", pda.config());
    return [
      await this.m
        .updateConfig({ ...c.risk, ...risk }, keys.arbiter ?? c.arbiter, keys.verifier ?? c.verifierPubkey)
        .accountsStrict({ admin, config: pda.config() })
        .instruction(),
    ];
  }

  async setPaused(admin: PublicKey, paused: boolean) {
    return [await this.m.setPaused(paused).accountsStrict({ admin, config: pda.config() }).instruction()];
  }

  // ── identity ─────────────────────────────────────────────────────────────
  /** Ed25519 verify of the verifier's attestation, then register_human, in one transaction. */
  async registerHuman(wallet: PublicKey, att: VerifyResponse) {
    const nullifier = nullifierBytes(att.nullifier_hash);
    const verify = Ed25519Program.createInstructionWithPublicKey({
      publicKey: new PublicKey(att.verifier_pubkey).toBytes(),
      message: new TextEncoder().encode(att.message),
      signature: Uint8Array.from(atob(att.signature), (c) => c.charCodeAt(0)),
    });
    const ix = await this.m
      .registerHuman(Array.from(nullifier), bn(att.valid_until))
      .accountsStrict({
        wallet,
        config: pda.config(),
        humanPass: pda.humanPass(att.nullifier_hash),
        instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
        systemProgram: SystemProgram.programId,
      })
      .instruction();
    return [verify, ix];
  }

  // ── markets ──────────────────────────────────────────────────────────────
  async createMarket(
    creator: PublicKey,
    p: {
      humanPass: PublicKey;
      questionUri: string;
      expiry: number;
      seedLiquidity: bigint;
      kind?: MarketKindInput;
      correlationTag?: Uint8Array | number[];
      nonce?: bigint;
    },
  ) {
    const nonce = p.nonce ?? randomNonce();
    const market = pda.market(creator, nonce);
    const kind =
      !p.kind || "creator" in p.kind
        ? { creator: {} }
        : {
            feed: {
              feedId: Array.from(p.kind.feed.feedId),
              strike: bn(p.kind.feed.strike),
              expo: p.kind.feed.expo,
              cmp: enumOf(p.kind.feed.cmp),
            },
          };
    const ix = await this.m
      .createMarket(bn(nonce), p.questionUri, kind, bn(p.expiry), bn(p.seedLiquidity), Array.from(p.correlationTag ?? new Uint8Array(32)))
      .accountsStrict({
        creator,
        config: pda.config(),
        humanPass: p.humanPass,
        market,
        twap: pda.twap(market),
        marketLp: pda.marketLp(market, creator),
        yesMint: pda.yesMint(market),
        noMint: pda.noMint(market),
        marketUsdc: pda.marketUsdc(market),
        creatorUsdc: this.usdc(creator),
        usdcMint: this.usdcMint,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .instruction();
    return { ixs: [ix], market, nonce };
  }

  private swapAccounts(trader: PublicKey, market: PublicKey, side: SideName) {
    const mint = this.outcomeMint(market, side);
    return {
      trader,
      config: pda.config(),
      market,
      twap: pda.twap(market),
      outcomeMint: mint,
      marketUsdc: pda.marketUsdc(market),
      traderUsdc: this.usdc(trader),
      traderOutcome: this.ata(mint, trader),
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    };
  }

  async buy(trader: PublicKey, market: PublicKey, side: SideName, usdcIn: bigint, minOut = 0n) {
    return [await this.m.buy(enumOf(side), bn(usdcIn), bn(minOut)).accountsStrict(this.swapAccounts(trader, market, side)).instruction()];
  }

  async sell(trader: PublicKey, market: PublicKey, side: SideName, shares: bigint, minOut = 0n) {
    return [
      this.ensureAta(trader, this.usdcMint, trader),
      await this.m.sell(enumOf(side), bn(shares), bn(minOut)).accountsStrict(this.swapAccounts(trader, market, side)).instruction(),
    ];
  }

  private setAccounts(owner: PublicKey, market: PublicKey) {
    return {
      owner,
      config: pda.config(),
      market,
      yesMint: pda.yesMint(market),
      noMint: pda.noMint(market),
      marketUsdc: pda.marketUsdc(market),
      ownerUsdc: this.usdc(owner),
      ownerYes: this.ata(pda.yesMint(market), owner),
      ownerNo: this.ata(pda.noMint(market), owner),
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    };
  }

  /** 1 USDC → 1 YES + 1 NO. */
  async mintSet(owner: PublicKey, market: PublicKey, amount: bigint) {
    return [await this.m.mintSet(bn(amount)).accountsStrict(this.setAccounts(owner, market)).instruction()];
  }

  /** 1 YES + 1 NO → 1 USDC (while trading). */
  async redeemSet(owner: PublicKey, market: PublicKey, amount: bigint) {
    return [await this.m.redeemSet(bn(amount)).accountsStrict(this.setAccounts(owner, market)).instruction()];
  }

  async addLiquidity(owner: PublicKey, market: PublicKey, amount: bigint) {
    return [
      await this.m
        .addLiquidity(bn(amount))
        .accountsStrict({ ...this.setAccounts(owner, market), marketLp: pda.marketLp(market, owner) })
        .instruction(),
    ];
  }

  async removeLiquidity(owner: PublicKey, market: PublicKey, shares: bigint) {
    return [
      this.ensureAta(owner, this.usdcMint, owner),
      await this.m
        .removeLiquidity(bn(shares))
        .accountsStrict({ ...this.setAccounts(owner, market), marketLp: pda.marketLp(market, owner) })
        .instruction(),
    ];
  }

  /** After resolution: winning tokens pay 1 USDC, Invalid pays 0.5 per token. */
  async redeem(owner: PublicKey, market: PublicKey, yesAmount: bigint, noAmount: bigint) {
    const a = this.setAccounts(owner, market);
    return [
      this.ensureAta(owner, this.usdcMint, owner),
      this.ensureAta(owner, a.yesMint, owner),
      this.ensureAta(owner, a.noMint, owner),
      await this.m
        .redeem(bn(yesAmount), bn(noAmount))
        .accountsStrict({
          owner,
          market,
          yesMint: a.yesMint,
          noMint: a.noMint,
          marketUsdc: a.marketUsdc,
          ownerUsdc: a.ownerUsdc,
          ownerYes: a.ownerYes,
          ownerNo: a.ownerNo,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .instruction(),
    ];
  }

  /** Permissionless crank. */
  async updateTwap(market: PublicKey) {
    return [await this.m.updateTwap().accountsStrict({ config: pda.config(), market, twap: pda.twap(market) }).instruction()];
  }

  async accrueBorrow(market: PublicKey) {
    return [await this.m.accrueBorrow().accountsStrict({ config: pda.config(), market }).instruction()];
  }

  // ── resolution ───────────────────────────────────────────────────────────
  async resolveAccounts(market: PublicKey) {
    const m = await this.must("market", market);
    return {
      market,
      humanPass: m.humanPass as PublicKey,
      marketUsdc: pda.marketUsdc(market),
      creatorUsdc: this.usdc(m.creator),
      insuranceUsdc: pda.insuranceUsdc(),
      tokenProgram: TOKEN_PROGRAM_ID,
    };
  }

  async proposeOutcome(creator: PublicKey, market: PublicKey, outcome: OutcomeName) {
    return [await this.m.proposeOutcome(enumOf(outcome)).accountsStrict({ creator, config: pda.config(), market }).instruction()];
  }

  async disputeOutcome(disputer: PublicKey, market: PublicKey) {
    return [
      await this.m
        .disputeOutcome()
        .accountsStrict({
          disputer,
          config: pda.config(),
          market,
          marketUsdc: pda.marketUsdc(market),
          disputerUsdc: this.usdc(disputer),
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .instruction(),
    ];
  }

  async arbitrate(arbiter: PublicKey, market: PublicKey, outcome: OutcomeName) {
    const m = await this.must("market", market);
    if ((m.disputer as PublicKey).equals(PublicKey.default)) throw new Error("market is not disputed");
    return [
      await this.m
        .arbitrate(enumOf(outcome))
        .accountsStrict({ arbiter, config: pda.config(), resolve: await this.resolveAccounts(market), disputerUsdc: this.usdc(m.disputer) })
        .instruction(),
    ];
  }

  /** Permissionless: settles a creator market once its windows have passed. */
  async finalizeMarket(market: PublicKey) {
    return [await this.m.finalizeMarket().accountsStrict({ config: pda.config(), resolve: await this.resolveAccounts(market) }).instruction()];
  }

  /** Permissionless: `priceUpdate` is a verified Pyth PriceUpdateV2 account. */
  async resolveFeedMarket(market: PublicKey, priceUpdate: PublicKey) {
    return [
      await this.m
        .resolveFeedMarket()
        .accountsStrict({ config: pda.config(), resolve: await this.resolveAccounts(market), priceUpdate })
        .instruction(),
    ];
  }

  // ── liquidity vault ──────────────────────────────────────────────────────
  async vaultDeposit(owner: PublicKey, amount: bigint) {
    return [
      await this.m
        .vaultDeposit(bn(amount))
        .accountsStrict({
          owner,
          config: pda.config(),
          vault: pda.vault(),
          vaultUsdc: pda.vaultUsdc(),
          vaultLp: pda.vaultLp(owner),
          ownerUsdc: this.usdc(owner),
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .instruction(),
    ];
  }

  async vaultRequestWithdraw(owner: PublicKey) {
    return [await this.m.vaultRequestWithdraw().accountsStrict({ owner, vaultLp: pda.vaultLp(owner) }).instruction()];
  }

  async vaultWithdraw(owner: PublicKey, shares: bigint) {
    return [
      this.ensureAta(owner, this.usdcMint, owner),
      await this.m
        .vaultWithdraw(bn(shares))
        .accountsStrict({
          owner,
          config: pda.config(),
          vault: pda.vault(),
          vaultUsdc: pda.vaultUsdc(),
          vaultLp: pda.vaultLp(owner),
          ownerUsdc: this.usdc(owner),
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .instruction(),
    ];
  }

  // ── margin ───────────────────────────────────────────────────────────────
  async openMarginAccount(owner: PublicKey) {
    return [await this.m.openMarginAccount().accountsStrict({ owner, margin: pda.margin(owner), systemProgram: SystemProgram.programId }).instruction()];
  }

  /** Deposit USDC; opens the margin account first when it doesn't exist yet. */
  async deposit(owner: PublicKey, amount: bigint) {
    const open = (await this.marginAccount(owner)) ? [] : await this.openMarginAccount(owner);
    return [
      ...open,
      await this.m
        .deposit(bn(amount))
        .accountsStrict({
          owner,
          config: pda.config(),
          margin: pda.margin(owner),
          collateralUsdc: pda.collateralUsdc(),
          vaultUsdc: pda.vaultUsdc(),
          ownerUsdc: this.usdc(owner),
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .instruction(),
    ];
  }

  async withdraw(owner: PublicKey, amount: bigint) {
    return [
      this.ensureAta(owner, this.usdcMint, owner),
      await this.m
        .withdraw(bn(amount))
        .accountsStrict({
          owner,
          config: pda.config(),
          margin: pda.margin(owner),
          collateralUsdc: pda.collateralUsdc(),
          ownerUsdc: this.usdc(owner),
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .remainingAccounts(await this.healthAccounts(owner))
        .instruction(),
    ];
  }

  private pledgeAccounts(owner: PublicKey, market: PublicKey, side: SideName) {
    const mint = this.outcomeMint(market, side);
    const margin = pda.margin(owner);
    return {
      owner,
      config: pda.config(),
      margin,
      market,
      outcomeMint: mint,
      escrow: pda.escrow(margin, mint),
      ownerTokens: this.ata(mint, owner),
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    };
  }

  async pledgeTokens(owner: PublicKey, market: PublicKey, side: SideName, amount: bigint) {
    return [await this.m.pledgeTokens(enumOf(side), bn(amount)).accountsStrict(this.pledgeAccounts(owner, market, side)).instruction()];
  }

  async unpledgeTokens(owner: PublicKey, market: PublicKey, side: SideName, amount: bigint) {
    const m = await this.must("marginAccount", pda.margin(owner));
    const pledge = (m.pledges as any[]).find((p) => p.token && p.token.market.equals(market) && Object.keys(p.token.side)[0] === side);
    if (!pledge) throw new Error("no such token pledge");
    const emptied = BigInt(pledge.token.amount.toString()) === amount;
    return [
      this.ensureAta(owner, this.outcomeMint(market, side), owner),
      await this.m
        .unpledgeTokens(enumOf(side), bn(amount))
        .accountsStrict(this.pledgeAccounts(owner, market, side))
        .remainingAccounts(await this.healthAccounts(owner, emptied ? { dropPledge: { market, side } } : {}))
        .instruction(),
    ];
  }

  async pledgeParlay(owner: PublicKey, ticket: PublicKey) {
    return [await this.m.pledgeParlay().accountsStrict({ owner, config: pda.config(), margin: pda.margin(owner), ticket }).instruction()];
  }

  async unpledgeParlay(owner: PublicKey, ticket: PublicKey) {
    return [
      await this.m
        .unpledgeParlay()
        .accountsStrict({ owner, config: pda.config(), margin: pda.margin(owner), ticket })
        .remainingAccounts(await this.healthAccounts(owner, { dropPledge: { ticket } }))
        .instruction(),
    ];
  }

  // ── leveraged positions ──────────────────────────────────────────────────
  private settleAccounts() {
    return { vault: pda.vault(), vaultUsdc: pda.vaultUsdc(), collateralUsdc: pda.collateralUsdc(), tokenProgram: TOKEN_PROGRAM_ID };
  }

  /** Open (or add to) a leveraged position worth `notional` USDC at entry. */
  async openPosition(owner: PublicKey, market: PublicKey, side: SideName, notional: bigint) {
    const margin = pda.margin(owner);
    const position = pda.position(margin, market, side);
    const ix = await this.m
      .openPosition(enumOf(side), bn(notional))
      .accountsStrict({
        owner,
        config: pda.config(),
        margin,
        market,
        position,
        ...this.settleAccounts(),
        systemProgram: SystemProgram.programId,
      })
      .remainingAccounts(await this.healthAccounts(owner, { addPosition: { position, market } }))
      .instruction();
    return { ixs: [ix], position };
  }

  /** Reduce a position by `shares` at mark (closes it at zero). */
  async modifyPosition(owner: PublicKey, position: PublicKey, shares: bigint) {
    const p = await this.must("perpPosition", position);
    return [
      await this.m
        .modifyPosition(bn(shares))
        .accountsStrict({ owner, config: pda.config(), margin: pda.margin(owner), market: p.market, position, ...this.settleAccounts() })
        .remainingAccounts(await this.healthAccounts(owner))
        .instruction(),
    ];
  }

  async closePosition(owner: PublicKey, position: PublicKey) {
    const p = await this.must("perpPosition", position);
    return [
      await this.m
        .closePosition()
        .accountsStrict({ owner, config: pda.config(), margin: pda.margin(owner), market: p.market, position, ...this.settleAccounts() })
        .remainingAccounts(await this.healthAccounts(owner))
        .instruction(),
    ];
  }

  // ── parlays ──────────────────────────────────────────────────────────────
  async placeParlay(owner: PublicKey, legs: Array<{ market: PublicKey; side: SideName }>, stake: bigint, nonce = randomNonce()) {
    const ticket = pda.parlay(owner, nonce);
    const ix = await this.m
      .placeParlay(bn(nonce), bn(stake), legs.map((l) => ({ side: enumOf(l.side) })))
      .accountsStrict({
        owner,
        config: pda.config(),
        ticket,
        vault: pda.vault(),
        vaultUsdc: pda.vaultUsdc(),
        ownerUsdc: this.usdc(owner),
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .remainingAccounts(legs.map((l) => rw(l.market)))
      .instruction();
    return { ixs: [ix], ticket, nonce };
  }

  private payoutAccounts(owner: PublicKey, ticket: PublicKey) {
    return { owner, config: pda.config(), ticket, vault: pda.vault(), vaultUsdc: pda.vaultUsdc(), ownerUsdc: this.usdc(owner), tokenProgram: TOKEN_PROGRAM_ID };
  }

  async cashOutParlay(owner: PublicKey, ticket: PublicKey, minOut = 0n) {
    return [
      this.ensureAta(owner, this.usdcMint, owner),
      await this.m
        .cashOutParlay(bn(minOut))
        .accountsStrict(this.payoutAccounts(owner, ticket))
        .remainingAccounts((await this.legMarkets(ticket)).map(ro))
        .instruction(),
    ];
  }

  /** Permissionless: record a resolved leg's result on the ticket. */
  async settleParlayLeg(ticket: PublicKey, legIndex: number) {
    const t = await this.must("parlayTicket", ticket);
    return [await this.m.settleParlayLeg(legIndex).accountsStrict({ ticket, market: t.legs[legIndex].market, vault: pda.vault() }).instruction()];
  }

  async claimParlay(owner: PublicKey, ticket: PublicKey) {
    return [this.ensureAta(owner, this.usdcMint, owner), await this.m.claimParlay().accountsStrict(this.payoutAccounts(owner, ticket)).instruction()];
  }

  // ── keeper ───────────────────────────────────────────────────────────────
  private async keeperClose(owner: PublicKey, position: PublicKey) {
    const p = await this.must("perpPosition", position);
    return { config: pda.config(), margin: pda.margin(owner), owner, market: p.market as PublicKey, position, ...this.settleAccounts() };
  }

  async deleverage(owner: PublicKey, position: PublicKey) {
    return [await this.m.deleverage().accountsStrict(await this.keeperClose(owner, position)).remainingAccounts(await this.healthAccounts(owner)).instruction()];
  }

  async liquidate(keeper: PublicKey, owner: PublicKey, position: PublicKey) {
    return [
      this.ensureAta(keeper, this.usdcMint, keeper),
      await this.m
        .liquidate()
        .accountsStrict({ keeper, close: await this.keeperClose(owner, position), keeperUsdc: this.usdc(keeper), insuranceUsdc: pda.insuranceUsdc() })
        .remainingAccounts(await this.healthAccounts(owner))
        .instruction(),
    ];
  }

  async settlePosition(owner: PublicKey, position: PublicKey) {
    return [await this.m.settlePosition().accountsStrict(await this.keeperClose(owner, position)).instruction()];
  }

  async liquidatePledgeTokens(keeper: PublicKey, owner: PublicKey, market: PublicKey, side: SideName) {
    const margin = pda.margin(owner);
    const mint = this.outcomeMint(market, side);
    return [
      await this.m
        .liquidatePledgeTokens()
        .accountsStrict({
          keeper,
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
        .remainingAccounts(await this.healthAccounts(owner, { writable: [market] }))
        .instruction(),
    ];
  }

  async liquidatePledgeParlay(keeper: PublicKey, owner: PublicKey, ticket: PublicKey) {
    return [
      await this.m
        .liquidatePledgeParlay()
        .accountsStrict({
          keeper,
          config: pda.config(),
          margin: pda.margin(owner),
          ticket,
          vault: pda.vault(),
          vaultUsdc: pda.vaultUsdc(),
          collateralUsdc: pda.collateralUsdc(),
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .remainingAccounts([...(await this.healthAccounts(owner)), ...(await this.legMarkets(ticket)).map(ro)])
        .instruction(),
    ];
  }

  async coverShortfall(keeper: PublicKey, owner: PublicKey) {
    return [
      await this.m
        .coverShortfall()
        .accountsStrict({
          keeper,
          margin: pda.margin(owner),
          insurance: pda.insurance(),
          insuranceUsdc: pda.insuranceUsdc(),
          vaultUsdc: pda.vaultUsdc(),
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .instruction(),
    ];
  }
}

export type { TransactionInstruction };
