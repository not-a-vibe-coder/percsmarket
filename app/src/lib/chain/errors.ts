/** Turn a failed transaction into one readable sentence. */
import { IDL } from "@percsmarket/sdk/client";

/** Plainer wording for program errors users can actually hit; everything else uses the IDL message. */
const PLAIN: Record<string, string> = {
  CorrelatedLegs: "Two of these legs are in the same correlation group (for CoinGecko markets, the same category, e.g. two Meme markets), so they can't share a ticket. Remove one.",
};

const byCode = new Map<number, string>(((IDL as any).errors ?? []).map((e: { code: number; name: string; msg: string }) => [e.code, PLAIN[e.name] ?? e.msg]));
const byMsg = new Map<string, string>(((IDL as any).errors ?? []).filter((e: { name: string }) => PLAIN[e.name]).map((e: { name: string; msg: string }) => [e.msg, PLAIN[e.name]!]));

export function txErrorMessage(e: unknown): string {
  const err = e as { message?: string; logs?: string[]; transactionLogs?: string[] };
  const text = [err?.message ?? String(e), ...(err?.logs ?? err?.transactionLogs ?? [])].join("\n");
  if (/User rejected|rejected the request|Transaction cancelled/i.test(text)) return "You cancelled the transaction in your wallet.";
  const anchor = text.match(/Error Message: ([^.\n]+)/);
  if (anchor) return byMsg.get(anchor[1]!) ?? anchor[1]!;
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
