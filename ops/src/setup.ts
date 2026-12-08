/**
 * Idempotent devnet setup after `deploy-program.sh`:
 *   1. test USDC mint (6 decimals, deployer is mint authority)
 *   2. initialize_config + initialize_pools
 *   3. demo risk params (--demo): decay, TWAP and resolution windows in minutes
 *   4. seed the liquidity vault (VAULT_SEED_USDC, default 250,000)
 *   5. write deployments/devnet.json, the verifier PEM, and print the env block
 *
 *   bun run setup:devnet -- --demo
 */
import { BN } from "@coral-xyz/anchor";
import { createMint, getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";
import { pda } from "@percsmarket/sdk/pda";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { context, writeRecord } from "./env";

const USDC = 1_000_000n;
const demo = Bun.argv.includes("--demo");
const vaultSeed = BigInt(Bun.env.VAULT_SEED_USDC ?? "250000") * USDC;

/** Short windows so a whole market lifecycle fits in a demo (~1h). */
const DEMO_PARAMS = {
  tauRamp: new BN(1_800), // leverage decays to 1x over 30 min…
  tauCut: new BN(300), // …ending 5 min before expiry
  minTradingWindow: new BN(600),
  twapWindow: new BN(60),
  proposeWindow: new BN(1_800),
  disputeWindow: new BN(600),
  vaultWithdrawCooldown: new BN(300),
  deleverGrace: new BN(60),
};

const ctx = context();
const { connection, deployer, verifier, record } = ctx;
const log = (s: string) => console.log(`• ${s}`);

const programInfo = await connection.getAccountInfo(new PublicKey(record.programId));
if (!programInfo?.executable) throw new Error(`program ${record.programId} is not deployed on devnet; run \`bun run deploy:devnet\` first`);
log(`program ${record.programId} is deployed`);

// 1. USDC
const configInfo = await connection.getAccountInfo(pda.config());
let usdcMint: PublicKey;
if (configInfo) {
  usdcMint = (await ctx.program.account.config.fetch(pda.config())).usdcMint as PublicKey;
  log(`config exists; USDC mint ${usdcMint.toBase58()}`);
} else if (record.usdcMint) {
  usdcMint = new PublicKey(record.usdcMint);
  log(`reusing USDC mint ${usdcMint.toBase58()}`);
} else {
  usdcMint = await createMint(connection, deployer, deployer.publicKey, null, 6);
  record.usdcMint = usdcMint.toBase58();
  writeRecord(record);
  log(`created test USDC mint ${usdcMint.toBase58()}`);
}
const client = ctx.client(usdcMint);
const arbiter = new PublicKey(Bun.env.ARBITER_PUBKEY ?? deployer.publicKey.toBase58());

// 2. config + pools
if (!configInfo) {
  await ctx.send(client.initializeConfig(deployer.publicKey, verifier.publicKey, arbiter));
  log("initialize_config");
}
if (!(await connection.getAccountInfo(pda.vault()))) {
  await ctx.send(client.initializePools(deployer.publicKey));
  log("initialize_pools");
}

// 3. demo params
if (demo) {
  await ctx.send(client.updateConfig(deployer.publicKey, DEMO_PARAMS));
  log("demo risk params set (30 min decay ramp, 5 min cutoff, 30/10 min propose/dispute)");
}

// 4. vault liquidity
const assets = BigInt((await connection.getTokenAccountBalance(pda.vaultUsdc())).value.amount);
if (assets < vaultSeed) {
  const need = vaultSeed - assets;
  const ata = await getOrCreateAssociatedTokenAccount(connection, deployer, usdcMint, deployer.publicKey);
  await mintTo(connection, deployer, usdcMint, ata.address, deployer, need);
  await ctx.send(client.vaultDeposit(deployer.publicKey, need));
  log(`seeded the vault with ${need / USDC} USDC`);
} else log(`vault already holds ${assets / USDC} USDC`);

// 5. record + env
record.usdcMint = usdcMint.toBase58();
record.admin = deployer.publicKey.toBase58();
record.arbiter = arbiter.toBase58();
record.verifier = verifier.publicKey.toBase58();
record.params = demo ? "demo" : (record.params ?? "default");
writeRecord(record);

// ed25519 PKCS#8 PEM for services/verifier (VERIFIER_PRIVATE_KEY): DER prefix + 32-byte seed
const pemPath = join(ctx.keyDir, "devnet-verifier.pem");
if (!existsSync(pemPath)) {
  const der = Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), Buffer.from(verifier.secretKey.subarray(0, 32))]);
  writeFileSync(pemPath, `-----BEGIN PRIVATE KEY-----\n${der.toString("base64")}\n-----END PRIVATE KEY-----\n`, { mode: 0o600 });
}

console.log(`
deployments/devnet.json updated. Env for the app and services:

NEXT_PUBLIC_SOLANA_CLUSTER=devnet
NEXT_PUBLIC_RPC_URL=${ctx.rpc}
NEXT_PUBLIC_PERCSMARKET_PROGRAM_ID=${record.programId}
NEXT_PUBLIC_USDC_MINT=${record.usdcMint}
PERCSMARKET_PROGRAM_ID=${record.programId}
VERIFIER_PUBLIC_KEY=${record.verifier}
VERIFIER_PRIVATE_KEY=<contents of ${pemPath}>
`);
