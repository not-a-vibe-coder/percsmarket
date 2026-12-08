/** Shared devnet ops context: connection, keys, client and the deployment record. */
import { AnchorProvider, Program, Wallet, type Idl } from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey, Transaction, sendAndConfirmTransaction, type TransactionInstruction } from "@solana/web3.js";
import { PercsmarketClient, IDL } from "@percsmarket/sdk/client";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const ROOT = join(import.meta.dir, "..", "..");
export const RECORD = join(ROOT, "deployments", "devnet.json");
const keyDir = join(homedir(), ".config", "percsmarket");

export function loadKeypair(path: string) {
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path, "utf8"))));
}

export interface Deployment {
  cluster: "devnet";
  programId: string;
  usdcMint?: string;
  admin?: string;
  arbiter?: string;
  verifier?: string;
  params?: string;
  updatedAt?: string;
}

export function readRecord(): Deployment {
  return existsSync(RECORD) ? JSON.parse(readFileSync(RECORD, "utf8")) : { cluster: "devnet", programId: (IDL as Idl).address };
}

export function writeRecord(d: Deployment) {
  writeFileSync(RECORD, JSON.stringify({ ...d, updatedAt: new Date().toISOString() }, null, 2) + "\n");
}

export function context() {
  const rpc = Bun.env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com";
  const connection = new Connection(rpc, "confirmed");
  const deployer = loadKeypair(Bun.env.DEPLOYER_KEYPAIR ?? join(keyDir, "devnet-deployer.json"));
  const verifier = loadKeypair(Bun.env.VERIFIER_KEYPAIR ?? join(keyDir, "devnet-verifier.json"));
  const program = new Program(IDL, new AnchorProvider(connection, new Wallet(deployer), { commitment: "confirmed" }));
  const record = readRecord();
  const client = (usdcMint: PublicKey) => new PercsmarketClient(program, usdcMint);
  const send = async (ixs: TransactionInstruction[] | Promise<TransactionInstruction[]>, signers: Keypair[] = [deployer]) =>
    sendAndConfirmTransaction(connection, new Transaction().add(...(await ixs)), signers, { commitment: "confirmed" });
  return { rpc, connection, deployer, verifier, program, record, client, send, keyDir };
}
