/**
 * PDA helpers. Seeds mirror programs/percsmarket/src (state.rs + instructions/*).
 * Kept out of the root export so math-only consumers don't load web3.js.
 */
import { PublicKey } from "@solana/web3.js";

export const PROGRAM_ID = new PublicKey("AEYmDZPNY6BwtZVJenpfpf3ctjYTGTsviQWNFNLSZqVi");

const enc = new TextEncoder();
const u64 = (n: bigint | number) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, BigInt(n), true);
  return b;
};
const find = (seeds: Uint8Array[], programId = PROGRAM_ID) => PublicKey.findProgramAddressSync(seeds, programId)[0];

export type SideName = "yes" | "no";

/** "0x…" nullifier hash → 32 bytes (zero-padded, like the verifier). */
export function nullifierBytes(hex: string): Uint8Array {
  const h = hex.replace(/^0x/i, "").padStart(64, "0");
  if (!/^[0-9a-fA-F]{64}$/.test(h)) throw new Error("nullifier must be 32-byte hex");
  return Uint8Array.from(h.match(/../g)!.map((b) => parseInt(b, 16)));
}

export const pda = {
  config: () => find([enc.encode("config")]),
  vault: () => find([enc.encode("vault")]),
  vaultUsdc: () => find([enc.encode("vault_usdc")]),
  insurance: () => find([enc.encode("insurance")]),
  insuranceUsdc: () => find([enc.encode("insurance_usdc")]),
  collateralUsdc: () => find([enc.encode("collateral_usdc")]),
  humanPass: (nullifierHex: string) => find([enc.encode("human"), nullifierBytes(nullifierHex)]),
  market: (creator: PublicKey, nonce: bigint | number) => find([enc.encode("market"), creator.toBytes(), u64(nonce)]),
  twap: (market: PublicKey) => find([enc.encode("twap"), market.toBytes()]),
  marketLp: (market: PublicKey, owner: PublicKey) => find([enc.encode("mlp"), market.toBytes(), owner.toBytes()]),
  yesMint: (market: PublicKey) => find([enc.encode("yes"), market.toBytes()]),
  noMint: (market: PublicKey) => find([enc.encode("no"), market.toBytes()]),
  marketUsdc: (market: PublicKey) => find([enc.encode("market_usdc"), market.toBytes()]),
  vaultLp: (owner: PublicKey) => find([enc.encode("vlp"), owner.toBytes()]),
  margin: (owner: PublicKey) => find([enc.encode("margin"), owner.toBytes()]),
  escrow: (margin: PublicKey, mint: PublicKey) => find([enc.encode("escrow"), margin.toBytes(), mint.toBytes()]),
  position: (margin: PublicKey, market: PublicKey, side: SideName) => find([enc.encode("pos"), margin.toBytes(), market.toBytes(), enc.encode(side)]),
  parlay: (owner: PublicKey, nonce: bigint | number) => find([enc.encode("parlay"), owner.toBytes(), u64(nonce)]),
};
