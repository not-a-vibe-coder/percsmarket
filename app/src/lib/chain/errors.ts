/** Turn a failed transaction into one readable sentence. */
import { IDL } from "@percsmarket/sdk/client";

const byCode = new Map<number, string>(((IDL as any).errors ?? []).map((e: { code: number; msg: string }) => [e.code, e.msg]));

export function txErrorMessage(e: unknown): string {
  const err = e as { message?: string; logs?: string[]; transactionLogs?: string[] };
  const text = [err?.message ?? String(e), ...(err?.logs ?? err?.transactionLogs ?? [])].join("\n");
  if (/User rejected|rejected the request|Transaction cancelled/i.test(text)) return "You cancelled the transaction in your wallet.";
  const anchor = text.match(/Error Message: ([^.\n]+)/);
  if (anchor) return anchor[1]!;
  const custom = text.match(/custom program error: 0x([0-9a-f]+)/i);
  if (custom) {
    const code = parseInt(custom[1]!, 16);
    if (byCode.has(code)) return byCode.get(code)!;
    if (code === 1) return "Not enough USDC in your wallet. Grab some test USDC from the faucet.";
  }
  if (/insufficient (funds|lamports)|Attempt to debit an account but found no record of a prior credit/i.test(text))
    return "Not enough SOL for fees. The faucet sends a little SOL with your test USDC.";
  if (/Blockhash not found|block height exceeded/i.test(text)) return "The network was slow and the transaction expired. Try again.";
  return (err?.message ?? "Transaction failed").split("\n")[0]!.slice(0, 200);
}
