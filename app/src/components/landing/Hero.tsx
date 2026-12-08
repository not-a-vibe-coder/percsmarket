import Link from "next/link";
import { DEFAULT_PARAMS } from "@percsmarket/sdk";
import { CATEGORIES } from "@/content/categories";
import { FEATURED, marketById } from "@/content/previewMarkets";

const cents = (p: number) => `${Math.round(p / 10_000)}¢`;

/** Opening section: the one h1 on the page, the pitch, and the featured markets. Static, no client JS. */
export function Hero() {
  return (
    <section id="top" aria-labelledby="hero-title" className="relative overflow-hidden px-[clamp(16px,4vw,56px)] pt-[clamp(112px,14vw,168px)] pb-[clamp(64px,8vw,112px)]">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(50% 45% at 15% 10%, rgba(139,92,246,.32), transparent 70%), radial-gradient(40% 40% at 85% 5%, rgba(236,72,153,.22), transparent 70%), radial-gradient(45% 40% at 60% 90%, rgba(34,211,238,.14), transparent 70%)",
        }}
      />
      <div className="relative mx-auto grid max-w-[1200px] items-center gap-12 min-[960px]:grid-cols-[1.1fr_.9fr]">
        <div>
          <p className="font-mono text-[12px] tracking-[0.16em] text-white/60 uppercase">Prediction markets on Solana</p>
          <h1 id="hero-title" className="mt-4 font-display text-[clamp(44px,7vw,88px)] leading-[0.95] font-bold tracking-[-0.04em]">
            Every belief is capital.
          </h1>
          <p className="mt-6 max-w-[540px] text-[clamp(16px,1.4vw,19px)] leading-relaxed text-white/70">
            Launch a YES/NO market, trade it with up to <span className="num">{DEFAULT_PARAMS.lMax.toString()}x</span> leverage that decays to{" "}
            <span className="num">1x</span> before resolution, pledge positions as collateral and stack parlays you can cash out live.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/onboarding" className="inline-flex h-12 items-center rounded-full bg-white px-6 text-[15px] font-semibold text-ink transition-colors hover:bg-white/90">
              Launch app
            </Link>
            <Link href="/onboarding?step=3" className="glass inline-flex h-12 items-center rounded-full px-6 text-[15px] font-semibold text-white">
              Create a market
            </Link>
          </div>
        </div>

        <ul aria-label="Featured markets" className="glass grid gap-1 rounded-[22px] p-2">
          {CATEGORIES.map((c) => {
            const m = marketById(FEATURED[c.id]);
            return (
              <li key={c.id} className="rounded-[16px] px-4 py-3 transition-colors hover:bg-white/5">
                <div className="flex items-center justify-between font-mono text-[11px] tracking-[0.14em] uppercase">
                  <span style={{ color: c.accent }}>{c.label}</span>
                  <span className="text-white/45">{m.kind === "feed" ? "Pyth feed" : "Creator"}</span>
                </div>
                <p className="mt-1.5 text-[15px] leading-snug font-medium text-white/90">{m.question}</p>
                <div className="mt-2 flex items-center gap-3">
                  <div className="flex h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
                    <span className="bg-yes" style={{ width: `${m.yes / 10_000}%` }} />
                  </div>
                  <span className="num text-[13px] text-yes">YES {cents(m.yes)}</span>
                  <span className="num text-[13px] text-no">NO {cents(1_000_000 - m.yes)}</span>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
