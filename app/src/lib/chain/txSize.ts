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

export interface TxGroup {
  name: string;
  ixs: TransactionInstruction[];
}
export interface TxStep {
  /** Group names in this transaction, e.g. ["Creator pass", "Create market"]. */
  names: string[];
  ixs: TransactionInstruction[];
}

/**
 * Pack ordered groups into as few transactions as possible, never splitting a group
 * or reordering them (the ed25519 verify must sit right before register_human, and
 * register_human must land before create_market uses the pass).
 */
export function packSteps(groups: TxGroup[], fits: (ixs: TransactionInstruction[]) => boolean): TxStep[] {
  const steps: TxStep[] = [];
  for (const g of groups.filter((g) => g.ixs.length)) {
    const last = steps[steps.length - 1];
    if (last && fits([...last.ixs, ...g.ixs])) {
      last.names.push(g.name);
      last.ixs.push(...g.ixs);
    } else steps.push({ names: [g.name], ixs: [...g.ixs] });
  }
  return steps;
}

/** Wallet/toast label for step i (0-based) of n. */
export const stepLabel = (s: TxStep, i: number, n: number) => `${s.names.join(" + ")}${n > 1 ? ` (${i + 1}/${n})` : ""}`;
