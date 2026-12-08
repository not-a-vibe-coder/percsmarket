/**
 * LiteSVM harness: the compiled program (target/deploy/percsmarket.so) runs
 * in-process. Instructions are built with the Anchor client from the IDL and
 * sent straight to the SVM; time is moved with `warp`.
 */
import { AnchorProvider, BN, Program, Wallet, type Idl } from "@coral-xyz/anchor";
import { ACCOUNT_SIZE, AccountLayout, MINT_SIZE, MintLayout, TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync, ASSOCIATED_TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Clock, FailedTransactionMetadata, LiteSVM } from "litesvm";
import { address as kitAddress, getTransactionDecoder, lamports as kitLamports } from "@solana/kit";
import { Connection, Ed25519Program, Keypair, PublicKey, SYSVAR_INSTRUCTIONS_PUBKEY, SystemProgram, Transaction, type TransactionInstruction } from "@solana/web3.js";
import idl from "@percsmarket/sdk/idl";
import { pda } from "@percsmarket/sdk/pda";
import { PercsmarketClient, type AccountName } from "@percsmarket/sdk/client";
import { existsSync } from "node:fs";

export const SO_PATH = new URL("../../target/deploy/percsmarket.so", import.meta.url).pathname;
export const hasProgram = existsSync(SO_PATH);
export const USDC = 1_000_000n;
export const PYTH_RECEIVER = new PublicKey("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");

const addr = (k: PublicKey) => kitAddress(k.toBase58());

export class Env {
  svm: LiteSVM;
  program: Program;
  admin = Keypair.generate();
  arbiter = Keypair.generate();
  verifier = Keypair.generate();
  usdcMint = Keypair.generate().publicKey;
  /** The SDK client the frontend uses, reading accounts straight from the SVM. */
  client: PercsmarketClient;

  constructor() {
    this.svm = new LiteSVM();
    const id = new PublicKey((idl as Idl).address);
    this.svm.addProgramFromFile(addr(id), SO_PATH);
    // the Anchor client is only used to encode instructions and decode accounts
    const provider = new AnchorProvider(new Connection("http://127.0.0.1:1"), new Wallet(this.admin), {});
    this.program = new Program(idl as Idl, provider);
    this.client = new PercsmarketClient(this.program, this.usdcMint, async (name: AccountName, address: PublicKey) =>
      this.exists(address) ? this.fetch(name, address) : null,
    );
    this.airdrop(this.admin.publicKey, 100_000_000_000n);
    this.airdrop(this.arbiter.publicKey, 1_000_000_000n);
    this.setMint(this.usdcMint, this.admin.publicKey);
    const c = this.svm.getClock();
    this.svm.setClock(new Clock(c.slot, c.epochStartTimestamp, c.epoch, c.leaderScheduleEpoch, 1_800_000_000n));
  }

  get m(): any {
    return this.program.methods;
  }

  now(): number {
    return Number(this.svm.getClock().unixTimestamp);
  }

  warp(seconds: number) {
    const c = this.svm.getClock();
    this.svm.setClock(new Clock(c.slot + 1n, c.epochStartTimestamp, c.epoch, c.leaderScheduleEpoch, c.unixTimestamp + BigInt(seconds)));
    this.svm.expireBlockhash();
  }

  /** Send instructions; throws with the program logs on failure. */
  send(ixs: TransactionInstruction[], signers: Keypair[]) {
    const tx = new Transaction();
    tx.recentBlockhash = this.svm.latestBlockhash();
    tx.feePayer = signers[0]!.publicKey;
    tx.add(...ixs);
    tx.sign(...signers);
    // LiteSVM 1.x takes @solana/kit transactions: decode the signed wire bytes
    const r = this.svm.sendTransaction(getTransactionDecoder().decode(tx.serialize()));
    this.svm.expireBlockhash();
    if (r instanceof FailedTransactionMetadata) {
      const err = new Error(`tx failed: ${r.toString()}\n${r.meta().logs().join("\n")}`);
      (err as any).logs = r.meta().logs();
      throw err;
    }
    return r;
  }

  /** Send SDK-built instructions. */
  async exec(ixs: TransactionInstruction[] | Promise<TransactionInstruction[]>, signers: Keypair[]) {
    return this.send(await ixs, signers);
  }

  async run(builder: any, signers: Keypair[]) {
    return this.send([await builder.instruction()], signers);
  }

  airdrop(to: PublicKey, amount: bigint) {
    this.svm.airdrop(addr(to), kitLamports(amount));
  }

  /** Raw account, or null when it doesn't exist. */
  account(address: PublicKey): { data: Uint8Array; lamports: bigint; owner: PublicKey; executable: boolean } | null {
    const a = this.svm.getAccount(addr(address));
    if (!a.exists) return null;
    return { data: Uint8Array.from(a.data), lamports: BigInt(a.lamports), owner: new PublicKey(a.programAddress), executable: a.executable };
  }

  setAccount(address: PublicKey, a: { data: Uint8Array; lamports: bigint | number; owner: PublicKey; executable?: boolean }) {
    this.svm.setAccount({
      address: addr(address),
      data: Uint8Array.from(a.data),
      lamports: kitLamports(BigInt(a.lamports)),
      programAddress: addr(a.owner),
      executable: a.executable ?? false,
      space: BigInt(a.data.length),
    });
  }

  fetch<T = any>(name: string, address: PublicKey): T {
    const acc = this.account(address);
    if (!acc) throw new Error(`missing ${name} ${address.toBase58()}`);
    return this.program.coder.accounts.decode(name, Buffer.from(acc.data)) as T;
  }

  exists(address: PublicKey) {
    const a = this.account(address);
    return !!a && a.lamports > 0n;
  }

  // ── SPL helpers (written directly into the SVM) ──────────────────────────
  setMint(address: PublicKey, authority: PublicKey) {
    const data = Buffer.alloc(MINT_SIZE);
    MintLayout.encode({ mintAuthorityOption: 1, mintAuthority: authority, supply: 0n, decimals: 6, isInitialized: true, freezeAuthorityOption: 0, freezeAuthority: PublicKey.default }, data);
    this.setAccount(address, { lamports: 1_000_000_000, data, owner: TOKEN_PROGRAM_ID });
  }

  /** Create (or overwrite) owner's USDC ATA with `amount`. */
  fundUsdc(owner: PublicKey, amount: bigint): PublicKey {
    const ata = getAssociatedTokenAddressSync(this.usdcMint, owner, true);
    const data = Buffer.alloc(ACCOUNT_SIZE);
    AccountLayout.encode(
      { mint: this.usdcMint, owner, amount, delegateOption: 0, delegate: PublicKey.default, state: 1, isNativeOption: 0, isNative: 0n, delegatedAmount: 0n, closeAuthorityOption: 0, closeAuthority: PublicKey.default },
      data,
    );
    this.setAccount(ata, { lamports: 1_000_000_000, data, owner: TOKEN_PROGRAM_ID });
    return ata;
  }

  tokenBalance(account: PublicKey): bigint {
    const a = this.account(account);
    if (!a) return 0n;
    return AccountLayout.decode(Buffer.from(a.data)).amount;
  }

  ata(mint: PublicKey, owner: PublicKey) {
    return getAssociatedTokenAddressSync(mint, owner, true);
  }

  user(usdc = 10_000n * USDC) {
    const kp = Keypair.generate();
    this.airdrop(kp.publicKey, 10_000_000_000n);
    this.fundUsdc(kp.publicKey, usdc);
    return kp;
  }

  // ── protocol setup ───────────────────────────────────────────────────────
  async init(overrides: Record<string, unknown> = {}) {
    await this.run(
      this.m.initializeConfig(this.verifier.publicKey, this.arbiter.publicKey).accountsStrict({
        admin: this.admin.publicKey,
        config: pda.config(),
        usdcMint: this.usdcMint,
        systemProgram: SystemProgram.programId,
      }),
      [this.admin],
    );
    await this.run(
      this.m.initializePools().accountsStrict({
        admin: this.admin.publicKey,
        config: pda.config(),
        usdcMint: this.usdcMint,
        vault: pda.vault(),
        vaultUsdc: pda.vaultUsdc(),
        insurance: pda.insurance(),
        insuranceUsdc: pda.insuranceUsdc(),
        collateralUsdc: pda.collateralUsdc(),
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      }),
      [this.admin],
    );
    if (Object.keys(overrides).length) await this.setRisk(overrides);
  }

  async setRisk(overrides: Record<string, unknown>) {
    const config = this.fetch("config", pda.config());
    await this.run(
      this.m.updateConfig({ ...config.risk, ...overrides }, this.arbiter.publicKey, this.verifier.publicKey).accountsStrict({ admin: this.admin.publicKey, config: pda.config() }),
      [this.admin],
    );
  }

  /** Ed25519 attestation exactly as services/verifier produces it. */
  attestation(wallet: PublicKey, nullifier: Uint8Array, validUntil: number, signer = this.verifier) {
    const hex = Buffer.from(nullifier).toString("hex");
    const message = Buffer.from(`${wallet.toBase58()}:0x${hex}:${validUntil}`, "utf8");
    return Ed25519Program.createInstructionWithPrivateKey({ privateKey: signer.secretKey, message });
  }

  async registerHuman(wallet: Keypair, nullifier = Keypair.generate().publicKey.toBytes()) {
    const validUntil = this.now() + 300;
    const ix = await this.m
      .registerHuman(Array.from(nullifier), new BN(validUntil))
      .accountsStrict({
        wallet: wallet.publicKey,
        config: pda.config(),
        humanPass: pda.humanPass(Buffer.from(nullifier).toString("hex")),
        instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
        systemProgram: SystemProgram.programId,
      })
      .instruction();
    this.send([this.attestation(wallet.publicKey, nullifier, validUntil), ix], [wallet]);
    return pda.humanPass(Buffer.from(nullifier).toString("hex"));
  }

  /** A trading creator market whose expiry clears ramp + cutoff + min window. */
  async createMarket(creator: Keypair, humanPass: PublicKey, opts: { nonce?: number; seed?: bigint; expiryIn?: number; kind?: any; tag?: number[] } = {}) {
    const nonce = opts.nonce ?? Math.floor(Math.random() * 1e9);
    const market = pda.market(creator.publicKey, nonce);
    const risk = this.fetch("config", pda.config()).risk;
    const expiry = this.now() + (opts.expiryIn ?? Number(risk.tauRamp) + Number(risk.tauCut) + Number(risk.minTradingWindow) + 3_600);
    await this.run(
      this.m
        .createMarket(new BN(nonce), "ipfs://question", opts.kind ?? { creator: {} }, new BN(expiry), new BN((opts.seed ?? 1_000n * USDC).toString()), opts.tag ?? Array(32).fill(0))
        .accountsStrict({
          creator: creator.publicKey,
          config: pda.config(),
          humanPass,
          market,
          twap: pda.twap(market),
          marketLp: pda.marketLp(market, creator.publicKey),
          yesMint: pda.yesMint(market),
          noMint: pda.noMint(market),
          marketUsdc: pda.marketUsdc(market),
          creatorUsdc: this.ata(this.usdcMint, creator.publicKey),
          usdcMint: this.usdcMint,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        }),
      [creator],
    );
    return { market, expiry, nonce };
  }

  swapAccounts(trader: PublicKey, market: PublicKey, side: "yes" | "no") {
    const mint = side === "yes" ? pda.yesMint(market) : pda.noMint(market);
    return {
      trader,
      config: pda.config(),
      market,
      twap: pda.twap(market),
      outcomeMint: mint,
      marketUsdc: pda.marketUsdc(market),
      traderUsdc: this.ata(this.usdcMint, trader),
      traderOutcome: this.ata(mint, trader),
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    };
  }

  async buy(trader: Keypair, market: PublicKey, side: "yes" | "no", usdc: bigint) {
    await this.run(this.m.buy({ [side]: {} }, new BN(usdc.toString()), new BN(0)).accountsStrict(this.swapAccounts(trader.publicKey, market, side)), [trader]);
  }

  async sell(trader: Keypair, market: PublicKey, side: "yes" | "no", shares: bigint) {
    await this.run(this.m.sell({ [side]: {} }, new BN(shares.toString()), new BN(0)).accountsStrict(this.swapAccounts(trader.publicKey, market, side)), [trader]);
  }

  async updateTwap(market: PublicKey) {
    await this.run(this.m.updateTwap().accountsStrict({ config: pda.config(), market, twap: pda.twap(market) }), [this.admin]);
  }

  async vaultDeposit(lp: Keypair, amount: bigint) {
    await this.run(
      this.m.vaultDeposit(new BN(amount.toString())).accountsStrict({
        owner: lp.publicKey,
        config: pda.config(),
        vault: pda.vault(),
        vaultUsdc: pda.vaultUsdc(),
        vaultLp: pda.vaultLp(lp.publicKey),
        ownerUsdc: this.ata(this.usdcMint, lp.publicKey),
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      }),
      [lp],
    );
  }

  resolveAccounts(market: PublicKey) {
    const m = this.fetch("market", market);
    return {
      market,
      humanPass: m.humanPass,
      marketUsdc: pda.marketUsdc(market),
      creatorUsdc: this.ata(this.usdcMint, m.creator),
      insuranceUsdc: pda.insuranceUsdc(),
      tokenProgram: TOKEN_PROGRAM_ID,
    };
  }

  /** Propose and finalize a creator market (no dispute). */
  async resolveCreator(creator: Keypair, market: PublicKey, outcome: "yes" | "no" | "invalid") {
    await this.resolveCreators([{ creator, market, outcome }]);
  }

  /** Propose every market once all have expired, then finalize them together after the dispute window. */
  async resolveCreators(list: Array<{ creator: Keypair; market: PublicKey; outcome: "yes" | "no" | "invalid" }>) {
    const latest = Math.max(...list.map((r) => Number(this.fetch("market", r.market).expiry)));
    if (latest >= this.now()) this.warp(latest - this.now() + 1);
    for (const r of list) await this.exec(this.client.proposeOutcome(r.creator.publicKey, r.market, r.outcome), [r.creator]);
    const risk = this.fetch("config", pda.config()).risk;
    this.warp(Number(risk.disputeWindow) + 1);
    for (const r of list) await this.exec(this.client.finalizeMarket(r.market), [this.admin]);
  }

  /** A fully verified PriceUpdateV2 account. */
  setPriceUpdate(address: PublicKey, feedId: Uint8Array, price: bigint, conf: bigint, expo: number, publishTime: number, full = true) {
    const parts: Buffer[] = [];
    const disc = new Bun.CryptoHasher("sha256").update("account:PriceUpdateV2").digest().subarray(0, 8);
    parts.push(Buffer.from(disc), Buffer.alloc(32));
    parts.push(full ? Buffer.from([1]) : Buffer.from([0, 3]));
    const body = Buffer.alloc(32 + 8 + 8 + 4 + 8 + 8 + 8 + 8 + 8);
    Buffer.from(feedId).copy(body, 0);
    body.writeBigInt64LE(price, 32);
    body.writeBigUInt64LE(conf, 40);
    body.writeInt32LE(expo, 48);
    body.writeBigInt64LE(BigInt(publishTime), 52);
    parts.push(body);
    this.setAccount(address, { lamports: 1_000_000_000, data: Buffer.concat(parts), owner: PYTH_RECEIVER });
  }
}

export const bn = (x: bigint | number) => new BN(x.toString());
export const big = (x: any) => BigInt(x.toString());

/** Short test params: 1h ramp, 10 min cutoff, 30 min minimum trading window. */
export const FAST = {
  tauRamp: bn(3_600),
  tauCut: bn(600),
  minTradingWindow: bn(1_800),
  twapWindow: bn(60),
  proposeWindow: bn(3_600),
  disputeWindow: bn(3_600),
  vaultWithdrawCooldown: bn(60),
  deleverGrace: bn(60),
  maxOpenMarkets: 10,
};
