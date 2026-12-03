"use client";

import Link from "next/link";
import { LogoMark } from "@/components/brand/Logo";
import { Chip } from "@/components/objects/Chip";
import { Ticket } from "@/components/objects/Ticket";
import { Orb, type OrbVariant } from "@/components/three/OrbScene";
import { CATEGORIES } from "@/content/categories";

export interface InfoPageContent {
  eyebrow: string;
  head: string[];
  body: string;
  orb: OrbVariant;
  /** Background wash, top to bottom. */
  wash: [string, string];
  glow: string;
  skin: number;
}

export const INFO_PAGES: InfoPageContent[] = [
  {
    eyebrow: "01 — Belief",
    head: ["Every belief", "is capital"],
    body: "Launch a YES/NO market in seconds and trade it the moment it goes live: spot, or with leverage that decays to 1x before the verdict.",
    orb: "coin",
    wash: ["#9cf0ff", "#5b3fd6"],
    glow: "#8b5cf6",
    skin: 0,
  },
  {
    eyebrow: "02 — Leverage",
    head: ["Stack it.", "Pledge it.", "Cash it out."],
    body: "Pledge live positions and parlay tickets as collateral, combine legs into one ticket, and cash out at the current odds whenever you want.",
    orb: "stack",
    wash: ["#ffd79a", "#c93a78"],
    glow: "#ec4899",
    skin: 1,
  },
];

/**
 * Info page, after the banking-app reference: a luminous wash fading into ink,
 * a fine grid band, a huge uppercase headline bottom-left and a white pill CTA.
 * The 3D orb sits top-centre on phones and on the right on desktop.
 */
export function InfoPage({
  page,
  index,
  total,
  onNext,
  onSignIn,
  onSkip,
  onDot,
}: {
  page: InfoPageContent;
  index: number;
  total: number;
  onNext: () => void;
  onSignIn: () => void;
  onSkip: () => void;
  onDot: (n: number) => void;
}) {
  const c = CATEGORIES[page.skin]!;
  return (
    <section className="relative flex min-h-[100svh] flex-col overflow-hidden text-white" aria-label={page.head.join(" ")}>
      {/* wash */}
      <div
        aria-hidden
        className="absolute inset-0"
        style={{
          background: `linear-gradient(180deg, ${page.wash[0]} 0%, ${page.wash[1]} 42%, #0b0814 78%, #07060b 100%)`,
        }}
      />
      <div
        aria-hidden
        className="absolute inset-0 opacity-50 mix-blend-soft-light"
        style={{ background: "radial-gradient(90% 60% at 80% 20%, rgba(255,255,255,.9), transparent 60%)" }}
      />
      {/* grid band */}
      <div
        aria-hidden
        className="absolute inset-x-0 top-[38%] h-[34%] opacity-40"
        style={{
          backgroundImage:
            "linear-gradient(rgba(255,255,255,.14) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.14) 1px, transparent 1px)",
          backgroundSize: "14px 14px",
          maskImage: "linear-gradient(180deg, transparent, #000 35%, #000 60%, transparent)",
          WebkitMaskImage: "linear-gradient(180deg, transparent, #000 35%, #000 60%, transparent)",
        }}
      />

      {/* top bar */}
      <header className="relative z-10 flex items-center justify-between px-[clamp(18px,4vw,56px)] pt-[max(18px,env(safe-area-inset-top))]">
        <Link href="/" aria-label="Percsmarket home" className="text-ink/90">
          <LogoMark size={30} />
        </Link>
        <div className="flex items-center gap-1.5" role="tablist" aria-label="Onboarding progress">
          {Array.from({ length: total }, (_, i) => (
            <button
              key={i}
              role="tab"
              aria-selected={i + 1 === index}
              aria-label={`Page ${i + 1}`}
              onClick={() => onDot(i + 1)}
              className={`h-1.5 cursor-pointer rounded-full transition-all duration-500 ${i + 1 === index ? "w-8 bg-ink" : "w-3 bg-ink/30"}`}
            />
          ))}
        </div>
        <button onClick={onSkip} className="cursor-pointer text-[14px] font-medium text-ink/75 hover:text-ink">
          Skip
        </button>
      </header>

      <div className="relative z-10 mx-auto grid w-full max-w-[1320px] flex-1 grid-cols-1 items-end gap-6 px-[clamp(18px,4vw,56px)] pb-[max(28px,env(safe-area-inset-bottom))] min-[900px]:grid-cols-[1.05fr_.95fr] min-[900px]:items-center">
        {/* orb (top-centre on phones, right on desktop) */}
        <div className="order-1 flex justify-center pt-4 min-[900px]:order-2 min-[900px]:pt-0">
          <div className="relative">
            <Orb variant={page.orb} glow={page.glow} startSkin={page.skin} size="min(72vw, 46svh, 520px)" />
            <div aria-hidden className="ob-float absolute -top-2 -left-6 max-[899px]:hidden" style={{ ["--r" as string]: "-14deg" }}>
              <Chip size="88px" color={c.accent} deep={c.deep} />
            </div>
            <div aria-hidden className="ob-float absolute -right-10 bottom-10 max-[899px]:hidden" style={{ ["--r" as string]: "9deg", animationDelay: "-1.6s" }}>
              <Ticket width="170px" leg="LEG 1" title={index === 1 ? "SOL > $300" : "Bill passes"} side="YES" price={index === 1 ? "62¢" : "54¢"} accent="#fff" />
            </div>
          </div>
        </div>

        {/* copy */}
        <div className="order-2 min-[900px]:order-1 min-[900px]:self-end min-[900px]:pb-[6vh]">
          <p className="font-mono text-[12px] tracking-[0.16em] text-white/70 uppercase">{page.eyebrow}</p>
          <h1 className="mt-3 font-display text-[clamp(40px,7vw,104px)] leading-[0.9] font-bold tracking-[-0.045em] uppercase">
            {page.head.map((l, i) => (
              <span key={l} className="ob-line block" style={{ animationDelay: `${120 + i * 90}ms` }}>
                {l}
              </span>
            ))}
          </h1>
          <p className="ob-line mt-5 max-w-[460px] text-[clamp(15px,1.25vw,18px)] leading-relaxed text-white/75" style={{ animationDelay: "380ms" }}>
            {page.body}
          </p>
          <div className="ob-line mt-8 grid max-w-[460px] gap-3" style={{ animationDelay: "480ms" }}>
            <button
              onClick={onNext}
              className="h-14 cursor-pointer rounded-full bg-white text-[17px] font-semibold text-ink shadow-[0_12px_30px_-12px_rgba(0,0,0,.5)] transition-transform hover:scale-[1.015] active:scale-[0.98]"
            >
              Continue
            </button>
            <button onClick={onSignIn} className="h-11 cursor-pointer text-[15px] font-medium text-white/85 hover:text-white">
              I already have an account
            </button>
          </div>
        </div>
      </div>

      <style>{`
        .ob-line{animation:ob-line .8s cubic-bezier(.22,1,.36,1) both}
        @keyframes ob-line{from{opacity:0;transform:translateY(18px)}to{opacity:1;transform:none}}
        .ob-float{animation:ob-float 4.2s ease-in-out infinite alternate;transform:rotate(var(--r))}
        @keyframes ob-float{from{transform:translateY(-8px) rotate(calc(var(--r) - 3deg))}to{transform:translateY(8px) rotate(calc(var(--r) + 3deg))}}
      `}</style>
    </section>
  );
}
