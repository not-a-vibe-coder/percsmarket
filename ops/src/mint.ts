/** Mint devnet test USDC to a wallet: bun run mint:devnet -- <wallet> [amount=1000] */
import { getMint, getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { PublicKey } from "@solana/web3.js";
import { context, loadKeypair } from "./env";

const [wallet, amount = "1000"] = Bun.argv.slice(2).filter((a) => a !== "--");
if (!wallet) throw new Error("usage: bun run mint:devnet -- <wallet> [amount]");
const { connection, deployer, record, keyDir } = context();
if (!record.usdcMint) throw new Error("no USDC mint yet; run setup:devnet first");
const mint = new PublicKey(record.usdcMint);
const ata = await getOrCreateAssociatedTokenAccount(connection, deployer, mint, new PublicKey(wallet));
const authority = (await getMint(connection, mint)).mintAuthority;
const faucetPath = join(keyDir, "devnet-faucet.json");
const signer = authority?.equals(deployer.publicKey) || !existsSync(faucetPath) ? deployer : loadKeypair(faucetPath);
const sig = await mintTo(connection, deployer, mint, ata.address, signer, BigInt(amount) * 1_000_000n);
console.log(`minted ${amount} test USDC to ${wallet} (${sig})`);
