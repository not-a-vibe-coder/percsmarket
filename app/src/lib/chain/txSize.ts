/** Will these instructions fit in one legacy transaction (with the compute-budget ixs `send` adds)? */
import { ComputeBudgetProgram, PublicKey, Transaction, type TransactionInstruction } from "@solana/web3.js";

export const MAX_TX_BYTES = 1232;
const DUMMY_BLOCKHASH = "11111111111111111111111111111111";

export function fitsOneTx(feePayer: PublicKey, ixs: TransactionInstruction[]): boolean {
  try {
    const tx = new Transaction({ feePayer, recentBlockhash: DUMMY_BLOCKHASH }).add(
      ComputeBudgetProgram.setComputeUnitLimit({ units: 1_000_000 }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 2_000 }),
      ...ixs,
    );
    return tx.serialize({ requireAllSignatures: false, verifySignatures: false }).length <= MAX_TX_BYTES;
  } catch {
    return false; // web3.js throws when the message is too large to encode
  }
}
