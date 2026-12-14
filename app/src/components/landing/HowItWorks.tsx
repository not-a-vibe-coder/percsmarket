"use client";

import { useEffect, useRef, useState } from "react";
import { DEFAULT_PARAMS } from "@percsmarket/sdk";
import { CATEGORIES } from "@/content/categories";
import { Chip } from "@/components/objects/Chip";
import { Ticket } from "@/components/objects/Ticket";
import { PixelIcon } from "@/components/pixel/PixelIcon";
import type { PixelIconName } from "@/components/pixel/icons";
import { coinStore } from "@/components/three/coinStore";
import { DecayChart } from "@/components/trade/DecayChart";
import { useLenis } from "@/components/providers/SmoothScroll";
import { clamp, easeInOutSine, mulberry32 } from "@/lib/math";
import { prefersReducedMotion } from "@/lib/useReducedMotion";

interface Step {
  n: string;
  head: [string, string];
  cap: [string, string];
  icon: PixelIconName;
  /** Coin angle (deg) at this step: 0 = YES face, 180 = NO face. */
  ry: number;
}

const STEPS: Step[] = [
  { n: "01", head: ["Launch", "in seconds"], cap: ["Connect a wallet. Post a bond.", "Seed it. Live on its own AMM."], icon: "check", ry: 0 },
  { n: "02", head: ["Leverage", "that decays"], cap: ["Up to 10x, ramping to 1x", "before the 0/1 jump. No bad debt."], icon: "hourglass", ry: 180 },
  { n: "03", head: ["Beliefs as", "collateral"], cap: ["Pledge YES/NO tokens and", "live parlays into one account."], icon: "coin", ry: 360 },
  { n: "04", head: ["Stack it.", "Cash out live."], cap: ["2–5 legs priced from", "current odds, any second."], icon: "ticket", ry: 720 },
];

const STORM = 10;
const HOUR = 3600n;

/** Frame unit helpers: desktop 1440×900, phone 390×780, scaled to fit. */
const f = (n: number) => `calc(var(--k) * ${n}px)`;

export function HowItWorks() {
  const sectionRef = useRef<HTMLElement>(null);
  const darkRef = useRef<HTMLDivElement>(null);
  const frontRef = useRef<HTMLDivElement>(null);
  const numRef = useRef<HTMLDivElement>(null);
  const stormRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [step, setStep] = useState(0);
  const [shown, setShown] = useState(0);
  const [swap, setSwap] = useState<"in" | "out">("in");
  const [tau, setTau] = useState(DEFAULT_PARAMS.tauCut + DEFAULT_PARAMS.tauRamp + 12n * HOUR);
  const [cat, setCat] = useState(0);
  const lenis = useLenis();

  /* ---- scroll → step, storm ---- */
  useEffect(() => {
    const sec = sectionRef.current!;
    const reduced = prefersReducedMotion();
    const rnd = mulberry32(42);
    const pieces = Array.from({ length: STORM }, (_, i) => ({
      a: rnd() * Math.PI * 2,
      ph: i / STORM + rnd() * 0.03,
      spin: (rnd() > 0.5 ? 1 : -1) * 360,
      size: 0.7 + rnd() * 0.7,
    }));

    let raf = 0;
    let lastStep = -1;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const W = window.innerWidth, H = window.innerHeight;
      const mobile = W < 820;
      const k = mobile ? Math.min(W / 390, H / 780) : Math.min(W / 1440, H / 900);
      sec.style.setProperty("--k", String(k));

      const r = sec.getBoundingClientRect();
      const p = clamp(-r.top / (r.height - H));
      const s = Math.floor(Math.min(p, 0.759) / 0.19);
      if (s !== lastStep) {
        lastStep = s;
        setStep(s);
      }
      if (coinStore.skin !== undefined) setCat((c) => (c === coinStore.skin ? c : coinStore.skin));

      const q = clamp((p - 0.76) / 0.24);
      const fade = 1 - clamp(4 * q);
      if (frontRef.current) frontRef.current.style.opacity = String(fade);
      if (numRef.current) numRef.current.style.opacity = String(fade);
      if (darkRef.current) darkRef.current.style.opacity = String(clamp(3.5 * q) * 0.55);
      coinStore.stormSpin = reduced ? 0 : 720 * q;

      const R = 0.55 * Math.hypot(W, H);
      const base = 0.085 * Math.min(W, H);
      pieces.forEach((pc, i) => {
        const el = stormRefs.current[i];
        if (!el) return;
        const sp = clamp((q - 0.45 * pc.ph) / 0.55);
        if (reduced || sp <= 0 || sp >= 1 || q <= 0 || q >= 1) {
          el.style.visibility = "hidden";
          return;
        }
        el.style.visibility = "visible";
        const rad = (0.06 + Math.pow(sp, 1.5) * 0.95) * R;
        const x = Math.cos(pc.a) * rad;
        const y = Math.sin(pc.a) * rad * 0.8;
        const sc = (0.2 + 1.7 * sp) * pc.size;
        el.style.transform = `translate(-50%,-50%) translate(${x}px,${y}px) scale(${sc}) rotate(${pc.spin * sp}deg)`;
        el.style.width = `${base}px`;
        el.style.opacity = String(Math.sin(Math.PI * sp) * clamp(5 * q) * clamp(6 * (1 - q)));
      });
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  /* ---- flip tween on step change + text crossfade ---- */
  useEffect(() => {
    const target = STEPS[step]!.ry;
    const from = coinStore.howFlip;
    if (prefersReducedMotion()) {
      coinStore.howFlip = target;
      setShown(step);
      return;
    }
    const halfTurns = clamp(Math.abs(target - from) / 180, 0.4, 2);
    const dur = 720 * halfTurns;
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const k = clamp((now - start) / dur);
      coinStore.howFlip = from + (target - from) * easeInOutSine(k);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const at = 0.38 * Math.min(dur, 720);
    const t1 = window.setTimeout(() => setSwap("out"), Math.max(0, at - 240));
    const t2 = window.setTimeout(() => {
      setShown(step);
      setSwap("in");
    }, at + 40);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [step]);

  /* ---- step 02: sweep τ through the ramp so the curve's marker travels ---- */
  useEffect(() => {
    if (shown !== 1 || prefersReducedMotion()) return;
    const P = DEFAULT_PARAMS;
    const span = Number(P.tauCut + P.tauRamp + 12n * HOUR);
    const start = performance.now();
    const id = window.setInterval(() => {
      const k = ((performance.now() - start) / 6000) % 1;
      setTau(BigInt(Math.round(span * (1 - k))));
    }, 60);
    return () => window.clearInterval(id);
  }, [shown]);

  const jump = (i: number) => {
    const sec = sectionRef.current!;
    const top = sec.getBoundingClientRect().top + window.scrollY;
    const y = top + (sec.offsetHeight - window.innerHeight) * (i * 0.19 + 0.095);
    if (lenis) lenis.scrollTo(y, { duration: 1.2 });
    else window.scrollTo({ top: y, behavior: "smooth" });
  };

  const st = STEPS[shown]!;
  const c = CATEGORIES[cat]!;
  const swapStyle: React.CSSProperties = {
    opacity: swap === "in" ? 1 : 0,
    translate: swap === "in" ? "0 0" : "0 -10px",
    transition: swap === "in" ? "opacity .46s, translate .46s cubic-bezier(.22,1,.36,1)" : "opacity .24s, translate .24s cubic-bezier(.5,0,.75,0)",
  };

  return (
    <section
      ref={sectionRef}
      id="how"
      aria-label="How Percsmarket works"
      className="relative h-[300vh] transition-[background-color] duration-700"
      style={{ backgroundColor: "var(--flood, #5b3fd6)", ["--k" as string]: "1" }}
    >
      {/* back layer: behind the WebGL coin */}
      <div className="sticky top-0 h-[100svh] overflow-hidden">
        <div ref={darkRef} className="absolute inset-0 bg-[#07060b] opacity-0" />
        <div className="absolute top-1/2 left-1/2 h-[calc(var(--k)*900px)] w-[calc(var(--k)*1440px)] -translate-x-1/2 -translate-y-1/2 max-[819px]:h-[calc(var(--k)*780px)] max-[819px]:w-[calc(var(--k)*390px)]">
          <div
            ref={numRef}
            aria-hidden
            className="absolute text-center font-display leading-none font-bold text-transparent max-[819px]:!top-[calc(var(--k)*175px)] max-[819px]:!left-0 max-[819px]:!w-full max-[819px]:!text-[calc(var(--k)*290px)]"
            style={{ left: f(470), top: f(200), width: f(500), fontSize: f(430), WebkitTextStroke: "1.6px rgba(255,255,255,.85)", ...swapStyle }}
          >
            {st.n}
          </div>
          <div
            data-coin-anchor="how"
            aria-hidden
            className="absolute max-[819px]:!top-[calc(var(--k)*220px)] max-[819px]:!left-[calc(var(--k)*95px)] max-[819px]:!h-[calc(var(--k)*200px)] max-[819px]:!w-[calc(var(--k)*200px)]"
            style={{ left: f(570), top: f(250), width: f(300), height: f(300) }}
          />
        </div>
        {/* storm */}
        <div aria-hidden className="pointer-events-none absolute top-1/2 left-1/2">
          {Array.from({ length: STORM }, (_, i) => (
            <div
              key={i}
              ref={(el) => {
                stormRefs.current[i] = el;
              }}
              className="invisible absolute top-0 left-0"
            >
              {i % 3 === 0 ? (
                <Ticket width="100%" leg={`LEG ${(i % 5) + 1}`} title={i % 2 ? "YES" : "NO"} side={i % 2 ? "YES" : "NO"} price="" accent="#fff" />
              ) : i % 3 === 1 ? (
                <Chip size="100%" color={CATEGORIES[i % 4]!.accent} deep={CATEGORIES[i % 4]!.deep} />
              ) : (
                <PixelIcon name={STEPS[i % 4]!.icon} size="100%" />
              )}
            </div>
          ))}
        </div>
      </div>

      {/* front layer: above the WebGL coin */}
      <div className="pointer-events-none sticky top-0 z-[5] -mt-[100svh] h-[100svh] overflow-hidden">
        <div
          ref={frontRef}
          className="absolute top-1/2 left-1/2 h-[calc(var(--k)*900px)] w-[calc(var(--k)*1440px)] -translate-x-1/2 -translate-y-1/2 max-[819px]:h-[calc(var(--k)*780px)] max-[819px]:w-[calc(var(--k)*390px)]"
        >
          <p
            className="absolute font-mono tracking-[0.16em] text-white/70 uppercase max-[819px]:!top-[calc(var(--k)*70px)] max-[819px]:!left-[calc(var(--k)*16px)] max-[819px]:!text-[calc(var(--k)*11px)]"
            style={{ left: f(44), top: f(250), fontSize: f(13) }}
          >
            How it works · {st.n} / 04
          </p>
          <h2
            className="absolute font-display leading-[0.93] font-bold tracking-[-0.035em] text-white uppercase max-[819px]:!top-[calc(var(--k)*92px)] max-[819px]:!left-[calc(var(--k)*16px)] max-[819px]:!text-[calc(var(--k)*40px)]"
            style={{ left: f(40), top: f(280), fontSize: f(84), ...swapStyle }}
          >
            {st.head[0]}
            <br />
            {st.head[1]}
          </h2>

          {/* step proof widget */}
          <div
            className="glass absolute rounded-[22px] p-4 max-[819px]:!top-auto max-[819px]:!bottom-[calc(var(--k)*150px)] max-[819px]:!left-[calc(var(--k)*16px)] max-[819px]:!w-[calc(var(--k)*358px)]"
            style={{ left: f(44), top: f(500), width: f(400), ...swapStyle }}
          >
            {shown === 0 && (
              <ul className="grid gap-2 text-[13px]">
                {[
                  ["Wallet", "connect, one signature to launch"],
                  ["Creator bond", "50 USDC, slashed if you lie"],
                  ["Seed liquidity", "100 USDC, opens at 50¢"],
                ].map(([a, b]) => (
                  <li key={a} className="flex items-baseline justify-between gap-3">
                    <span className="font-semibold text-white">{a}</span>
                    <span className="text-right text-white/65">{b}</span>
                  </li>
                ))}
              </ul>
            )}
            {shown === 1 && <DecayChart tau={tau} accent={c.accent} compact />}
            {shown === 2 && (
              <div className="grid gap-2 text-[12px]">
                {[
                  ["USDC", 1, "#ffffff"],
                  ["YES tokens", 0.72, c.accent],
                  ["Parlay ticket", 0.48, "#22d3ee"],
                ].map(([label, w, col]) => (
                  <div key={label as string}>
                    <div className="mb-1 flex justify-between text-white/75">
                      <span>{label as string}</span>
                      <span className="font-mono text-white/50">{w === 1 ? "full value" : "haircut"}</span>
                    </div>
                    <div className="relative h-3 overflow-hidden rounded-full bg-white/10">
                      <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${(w as number) * 100}%`, background: col as string }} />
                      <div
                        className="absolute inset-y-0 right-0 bg-white/25 backdrop-blur-sm"
                        style={{ width: `${(1 - (w as number)) * 100}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
            {shown === 3 && (
              <div className="flex items-center gap-3">
                <div className="flex -space-x-3">
                  {[0, 1, 2].map((i) => (
                    <Chip key={i} size="40px" tilt={0} color={CATEGORIES[i]!.accent} deep={CATEGORIES[i]!.deep} />
                  ))}
                </div>
                <div className="text-[13px] leading-snug text-white/75">
                  Every leg is priced off its market&apos;s live mark, so the ticket always has a cash-out value.
                </div>
              </div>
            )}
          </div>

          <div
            className="pointer-events-auto absolute grid gap-1.5 max-[819px]:!top-auto max-[819px]:!bottom-[calc(var(--k)*96px)] max-[819px]:!left-1/2 max-[819px]:!flex max-[819px]:-translate-x-1/2"
            style={{ left: f(1300), top: f(300) }}
          >
            {STEPS.map((s, i) => (
              <button
                key={s.n}
                aria-label={`Step ${s.n}: ${s.head.join(" ")}`}
                aria-current={i === step}
                onClick={() => jump(i)}
                className={`grid size-[58px] cursor-pointer place-items-center rounded-full border-[1.5px] transition-colors duration-300 max-[819px]:size-[46px] ${
                  i === step ? "border-white bg-white" : "border-white/70 bg-transparent hover:bg-white/10"
                }`}
              >
                <PixelIcon name={s.icon} size={24} style={i === step ? { filter: "invert(1) hue-rotate(180deg)" } : undefined} />
              </button>
            ))}
          </div>

          <p
            className="absolute text-right font-mono leading-relaxed tracking-[0.12em] text-white/90 uppercase max-[819px]:!right-0 max-[819px]:!bottom-[calc(var(--k)*40px)] max-[819px]:!left-0 max-[819px]:!top-auto max-[819px]:!text-center max-[819px]:!text-[calc(var(--k)*11px)]"
            style={{ right: f(44), top: f(620), fontSize: f(14), ...swapStyle }}
          >
            {st.cap[0]}
            <br />
            {st.cap[1]}
          </p>
        </div>
      </div>
    </section>
  );
}
