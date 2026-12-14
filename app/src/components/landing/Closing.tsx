import Link from "next/link";
import { Aurora } from "@/components/fx/Aurora";
import { Logo } from "@/components/brand/Logo";
import { Chip } from "@/components/objects/Chip";
import { CATEGORIES } from "@/content/categories";

const STACK = ["Solana", "Pyth", "CoinGecko", "World ID", "Solflare"];

/** Final call to action and footer. */
export function Closing() {
  return (
    <section aria-label="Get started" className="relative overflow-hidden bg-ink">
      <div className="relative mx-[clamp(12px,2vw,28px)] mb-[clamp(12px,2vw,28px)] overflow-hidden rounded-[clamp(24px,3vw,40px)] px-[clamp(20px,5vw,80px)] pt-[clamp(80px,12vw,160px)] pb-[clamp(36px,5vw,64px)] max-[819px]:flex max-[819px]:min-h-[calc(100svh-12px)] max-[819px]:flex-col max-[819px]:pt-24">
        <Aurora intensity={0.7} />
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(80%_60%_at_50%_0%,transparent,rgba(7,6,11,.65))]" />

        <div aria-hidden className="pointer-events-none absolute top-[12%] right-[6%] max-[819px]:hidden">
          <div className="closing-bob" style={{ ["--rot" as string]: "14deg", animationDuration: "4.4s" }}>
            <Chip size="140px" color={CATEGORIES[0]!.accent} deep={CATEGORIES[0]!.deep} />
          </div>
        </div>
        <div aria-hidden className="pointer-events-none absolute bottom-[28%] left-[4%] max-[819px]:hidden">
          <div className="closing-bob" style={{ ["--rot" as string]: "-10deg", animationDuration: "3.8s", animationDelay: "-1.2s" }}>
            <Chip size="96px" color={CATEGORIES[3]!.accent} deep={CATEGORIES[3]!.deep} />
          </div>
        </div>

        <div className="relative text-center max-[819px]:my-auto">
          <p className="font-mono text-[12px] tracking-[0.18em] text-white/70 uppercase">Your move</p>
          <h2 className="mx-auto mt-4 max-w-[12ch] font-display text-[clamp(52px,9vw,148px)] leading-[0.88] font-bold tracking-[-0.055em] text-white">
            Put your call on chain.
          </h2>
          <p className="mx-auto mt-6 max-w-[520px] text-[clamp(15px,1.3vw,18px)] text-white/70">
            Launch a market in seconds, trade it with leverage that knows when to stop, and turn every live position into collateral.
          </p>
          <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
            <Link href="/onboarding" className="inline-flex h-12 items-center rounded-full bg-white px-7 text-[15px] font-semibold text-ink transition-transform hover:scale-[1.03]">
              Launch app
            </Link>
            <Link href="/onboarding?step=3" className="glass inline-flex h-12 items-center rounded-full px-7 text-[15px] font-semibold text-white transition-transform hover:scale-[1.03]">
              Create a market
            </Link>
          </div>
        </div>

        <footer className="relative mt-[clamp(80px,10vw,140px)] max-[819px]:mt-10 flex flex-wrap items-center justify-between gap-5 border-t border-white/15 pt-6 text-[13px] text-white/60">
          <Logo className="text-[17px] text-white" size={22} />
          <ul className="flex flex-wrap gap-x-5 gap-y-2 font-mono text-[11px] tracking-[0.14em] uppercase">
            {STACK.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
          <span className="num">© 2026 Percsmarket</span>
        </footer>
      </div>
      <style>{`.closing-bob{animation:closing-bob 4s ease-in-out infinite alternate;transform:rotate(var(--rot))}@keyframes closing-bob{from{transform:translateY(-8px) rotate(calc(var(--rot) - 3deg))}to{transform:translateY(8px) rotate(calc(var(--rot) + 3deg))}}`}</style>
    </section>
  );
}
