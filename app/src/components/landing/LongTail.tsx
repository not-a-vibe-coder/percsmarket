import Link from "next/link";
import { CgCredit } from "@/components/app/CgCredit";

/** What CoinGecko data powers: long-tail markets on any Solana token. Static, no numbers (none are made up). */
const FEATURES = [
  {
    k: "01",
    title: "Any Solana token",
    body: "Search every listed coin and every Solana token with a pool. On-chain tokens are pinned to the exact pool you pick.",
    accent: "#a78bfa",
  },
  {
    k: "02",
    title: "Fair odds vs the market",
    body: "Realized volatility from CoinGecko history feeds a lognormal model. You see its odds next to the pool price and the gap in points.",
    accent: "#f472b6",
  },
  {
    k: "03",
    title: "A risk card that bites",
    body: "Pool liquidity, 24h volume, volatility, market cap, FDV and pool age. Thin or wild tokens get a lower leverage cap, with the reason shown.",
    accent: "#fbbf24",
  },
  {
    k: "04",
    title: "Evidence at expiry",
    body: "The first CoinGecko price at or after expiry, with its timestamp, implies YES or NO. Creators propose from it and anyone can dispute with it.",
    accent: "#67e8f9",
  },
] as const;

export function LongTail() {
  return (
    <section id="long-tail" aria-label="Long-tail markets powered by CoinGecko" className="relative overflow-hidden bg-ink px-[clamp(16px,2.7vw,40px)] py-[clamp(72px,8vw,120px)] text-white">
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_50%_at_85%_0%,rgba(139,92,246,.22),transparent),radial-gradient(50%_45%_at_0%_100%,rgba(236,72,153,.16),transparent)]" />

      <div className="relative flex flex-wrap items-end justify-between gap-6">
        <div>
          <p className="font-mono text-[12px] tracking-[0.18em] text-white/60 uppercase">New · the long tail</p>
          <h2 className="mt-4 max-w-[14ch] font-display text-[clamp(44px,6vw,88px)] leading-[0.9] font-bold tracking-[-0.045em]">Any token. Fair odds. Honest risk.</h2>
        </div>
        <p className="max-w-[380px] font-mono text-[clamp(13px,1.05vw,15px)] leading-[1.5] text-white/65">
          Pyth prices a handful of assets. CoinGecko covers the rest of Solana, so anyone can open a market on the long tail, with odds, risk and resolution evidence that all come from CoinGecko data.
        </p>
      </div>

      <ul className="relative mt-[clamp(40px,5vw,64px)] grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {FEATURES.map((f) => (
          <li key={f.k} className="glass flex flex-col rounded-[22px] p-5">
            <span className="num text-[12px] font-semibold" style={{ color: f.accent }}>
              {f.k}
            </span>
            <h3 className="mt-6 font-display text-[22px] leading-tight font-bold tracking-[-0.02em]">{f.title}</h3>
            <p className="mt-2 text-[14px] leading-[1.5] text-white/65">{f.body}</p>
          </li>
        ))}
      </ul>

      <div className="relative mt-8 flex flex-wrap items-center justify-between gap-4">
        <Link href="/create" className="inline-flex h-12 items-center rounded-full bg-white px-7 text-[15px] font-semibold text-ink transition-transform hover:scale-[1.03]">
          Create a long-tail market
        </Link>
        <div className="text-right">
          <CgCredit className="text-[13px]" />
          <p className="mt-1 text-[11px] text-white/40">Model odds are a statistical estimate, not advice. Leverage caps from the risk card apply in the app; the on-chain cap is unchanged.</p>
        </div>
      </div>
    </section>
  );
}
