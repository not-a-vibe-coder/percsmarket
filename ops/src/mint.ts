/** Mint devnet test USDC to a wallet: bun run mint:devnet -- <wallet> [amount=1000] */
import { getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";
import { context } from "./env";

const [wallet, amount = "1000"] = Bun.argv.slice(2).filter((a) => a !== "--");
if (!wallet) throw new Error("usage: bun run mint:devnet -- <wallet> [amount]");
const { connection, deployer, record } = context();
if (!record.usdcMint) throw new Error("no USDC mint yet; run setup:devnet first");
const mint = new PublicKey(record.usdcMint);
const ata = await getOrCreateAssociatedTokenAccount(connection, deployer, mint, new PublicKey(wallet));
const sig = await mintTo(connection, deployer, mint, ata.address, deployer, BigInt(amount) * 1_000_000n);
console.log(`minted ${amount} test USDC to ${wallet} (${sig})`);
