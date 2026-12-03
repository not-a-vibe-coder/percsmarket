"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_PARAMS, USDC_UNIT, legEntryPrice } from "@percsmarket/sdk";
import { Aurora } from "@/components/fx/Aurora";
import { Chip } from "@/components/objects/Chip";
import { LegCard } from "@/components/objects/LegCard";
import type { PixelIconName } from "@/components/pixel/icons";
import { ParlaySlip, type SlipLeg } from "@/components/trade/ParlaySlip";
import { CATEGORIES } from "@/content/categories";
import { PREVIEW_MARKETS, marketById } from "@/content/previewMarkets";
import { clamp, damp, easeInOutCubic, easeOutBack, glide, invLerp, lerp } from "@/lib/math";
import { useLiveMarks } from "@/lib/useLiveMarks";
import { prefersReducedMotion } from "@/lib/useReducedMotion";

type Pose = [x: number, y: number, rot: number, scale: number, opacity: number];

const N = 12;
const ICONS: PixelIconName[] = ["coin", "ticket", "hourglass", "bolt", "chart", "check", "cross"];
const cents = (p: number) => `${Math.round(p / 10_000)}¢`;

/** The twelve legs on the cards. */
const LEGS = Array.from({ length: N }, (_, i) => {
  const m = PREVIEW_MARKETS[i % PREVIEW_MARKETS.length]!;
  const c = CATEGORIES.find((x) => x.id === m.category)!;
  const side = i >= PREVIEW_MARKETS.length ? "NO" : "YES";
  return { m, c, side: side as "YES" | "NO", icon: ICONS[i % ICONS.length]! };
});

/** Words of the process headline; `g` marks the grey accent words. */
const LINE1: Array<{ w: string; g?: boolean; chip?: boolean }> = [{ w: "From", g: true }, { w: "one" }, { w: "belief" }, { w: "", chip: true }, { w: "to", g: true }];
const LINE2: Array<{ w: string; g?: boolean }> = [{ w: "a" }, { w: "parlay," }, { w: "priced", g: true }, { w: "live" }];

/* ---------------------------------------------------------------- poses */

function step(cw: number, R: number) {
  return 2 * Math.asin(Math.min(1, (1.05 * cw) / (2 * R)));
}

function fanPose(i: number, W: number, H: number, cw: number, mobile: boolean): Pose {
  if (i > 5) return [W * 0.5, H * 1.4, 0, 1, 0];
  const R = mobile ? W * 1.35 : (1250 * W) / 1440;
  const th = (i - 2.5) * step(cw, R);
  const cx = mobile ? W * 0.5 : W * 0.55;
  const cy = H * 0.9 + R;
  return [cx + R * Math.sin(th) - (mobile ? 0 : W * 0.02), cy - R * Math.cos(th) + (mobile ? cw * 0.2 : 0), (th * 180) / Math.PI, 1, 1];
}

const SCATTER_D: Array<[number, number, number]> = [[0.08, 0.5, -20], [0.2, 0.88, -12], [0.8, 0.86, 14], [0.38, 1.04, -8], [0.92, 0.46, 16], [0.62, 1.04, 9]];
const SCATTER_M: Array<[number, number, number]> = [[0.06, 0.64, -20], [0.45, 0.7, 12], [0.94, 0.64, 16], [0.22, 0.95, -14], [0.72, 0.98, 9], [0.5, 1.3, 0]];

function scatterPose(i: number, W: number, H: number, mobile: boolean): Pose {
  if (i > 5) return [W * 0.5, H * 1.4, 0, 1, 0];
  const [fx, fy, r] = (mobile ? SCATTER_M : SCATTER_D)[i]!;
  return [fx * W, (H < 500 && fy < 0.1 ? fy + 0.08 : fy) * H, r, 1, 1];
}

function pilePose(i: number, W: number, H: number, cw: number): Pose {
  const sign = i % 2 ? 1 : -1;
  return [W * 0.5 + ((i % 3) - 1) * cw * 0.08, H * 0.64 + (((i * 7) % 5) - 2) * cw * 0.04, sign * (4 + i * 1.3), 1, 1];
}

function wheelPose(i: number, rot: number, W: number, H: number, cw: number, mobile: boolean): Pose {
  const R = mobile ? W * 1.2 : (900 * W) / 1440;
  const slot = ((((i + rot) % N) + N) % N) - 5.5;
  const a = slot * step(cw, R);
  const cx = W * 0.5;
  const cy = (mobile ? H * 0.78 : H * 0.84) + R;
  const deg = (a * 180) / Math.PI;
  return [cx + R * Math.sin(a), cy - R * Math.cos(a), deg, 1, Math.abs(deg) < 62 ? 1 : 0];
}

const mixPose = (a: Pose, b: Pose, t: number): Pose => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t), lerp(a[3], b[3], t), lerp(a[4], b[4], t)];

/* ------------------------------------------------------------ component */

export function ParlayStory() {
  const sectionRef = useRef<HTMLElement>(null);
  const cardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const processRef = useRef<HTMLDivElement>(null);
  const windowRef = useRef<HTMLDivElement>(null);
  const windowBgRef = useRef<HTMLDivElement>(null);
  const slipRef = useRef<HTMLDivElement>(null);
  const blackRef = useRef<HTMLDivElement>(null);
  const [words, setWords] = useState(false);
  const [skyWords, setSkyWords] = useState(false);
  const [slipLive, setSlipLive] = useState(false);

  /* slip legs, priced live from preview marks */
  const slipMarkets = useMemo(() => ["sol-300", "final", "album"].map(marketById), []);
  const base = useMemo(() => slipMarkets.map((m) => m.yes), [slipMarkets]);
  const marks = useLiveMarks(base, { enabled: slipLive, seed: 9 });
  const slipLegs: SlipLeg[] = slipMarkets.map((m, i) => {
    const side = i === 2 ? "no" : "yes";
    const c = CATEGORIES.find((x) => x.id === m.category)!;
    return {
      market: m.id,
      label: m.short,
      accent: c.accent,
      side,
      entry: legEntryPrice(side, BigInt(m.yes), DEFAULT_PARAMS.openSpreadBps),
      state: "open",
      mark: marks[i]!,
    };
  });

  useEffect(() => {
    const sec = sectionRef.current!;
    const reduced = prefersReducedMotion();
    const shown: Pose[] = Array.from({ length: N }, () => [0, 0, 0, 1, 0]);
    let first = true;
    let enteredAt = -1;
    let skyShown = 0;
    let last = performance.now();
    let raf = 0;

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(64, now - last);
      last = now;
      const W = window.innerWidth;
      const H = window.innerHeight;
      const mobile = W < 820 && W < H * 1.1;
      const cw = mobile ? Math.min(W * 0.3, H * 0.2) : Math.min(W / 1440, H / 780) * 218;
      sec.style.setProperty("--cw", String(cw));

      const r = sec.getBoundingClientRect();
      if (r.bottom < -H || r.top > H * 1.5) return;
      const p = clamp(-r.top / (r.height - H));

      // cards rise into the fan when the section first arrives
      if (enteredAt < 0 && r.top < H * 0.55) enteredAt = now;
      const riseT = enteredAt < 0 ? 0 : (now - enteredAt) / 1000;

      // process words
      if (p > 0.005 || r.top < H * 0.2) setWords(true);

      const pScatter = easeInOutCubic(invLerp(0.03, 0.13, p));
      const pPile = easeInOutCubic(invLerp(0.2, 0.3, p));
      const pWheel = glide(invLerp(0.3, 0.4, p));
      const wheelRot = -3 * easeInOutCubic(invLerp(0.4, 0.56, p));

      let settled = true;
      for (let i = 0; i < N; i++) {
        let target = fanPose(i, W, H, cw, mobile);
        if (pScatter > 0) target = mixPose(target, scatterPose(i, W, H, mobile), pScatter);
        if (pPile > 0) {
          const pile = pilePose(i, W, H, cw);
          const from = i > 5 ? ([W * 0.5, H * 1.2, 0, 1, 0] as Pose) : target;
          target = mixPose(from, pile, pPile);
          if (i > 5) target[4] = pPile;
        }
        if (pWheel > 0) target = mixPose(target, wheelPose(i, wheelRot, W, H, cw, mobile), pWheel);
        else if (wheelRot !== 0) target = wheelPose(i, wheelRot, W, H, cw, mobile);

        // rise-in for the fan
        if (i <= 5 && p < 0.02) {
          const order = [5, 2, 0, 1, 3, 4].indexOf(i);
          const k = reduced ? 1 : clamp((riseT - order * 0.08) / 0.7);
          const e = easeOutBack(k);
          target = [target[0], lerp(H + cw * 1.2, target[1], e), lerp(target[2] + 8, target[2], e), 1, k > 0 ? 1 : 0];
        }

        const s = shown[i]!;
        if (first || reduced || p < 0.02) shown[i] = target;
        else {
          const k = damp(0.055 + (i % 4) * 0.008, dt);
          for (let j = 0; j < 5; j++) s[j] = s[j]! + (target[j]! - s[j]!) * k;
          if (Math.abs(s[0] - target[0]) > 3 || Math.abs(s[1] - target[1]) > 3 || Math.abs(s[2] - target[2]) > 1) settled = false;
        }
        const el = cardRefs.current[i];
        const v = shown[i]!;
        if (el) {
          el.style.transform = `translate3d(${v[0]}px,${v[1]}px,0) rotate(${v[2]}deg) scale(${v[3]})`;
          el.style.opacity = String(v[4]);
        }
      }
      first = false;

      // process block fades in with the section and out as the window grows
      if (processRef.current) processRef.current.style.opacity = String(clamp(1 - invLerp(0.6, 0.66, p)));

      // aurora window: gated until the wheel has finished and every card settled
      const allowed = p >= 0.56 && settled;
      const skyTarget = allowed ? invLerp(0.62, 0.74, p) : 0;
      skyShown = reduced ? skyTarget : skyShown + (skyTarget - skyShown) * damp(0.09, dt);
      const g = easeInOutCubic(skyShown);
      const win = windowRef.current;
      if (win) {
        const ww = mobile ? 0.42 : 0.17;
        const wh = mobile ? 0.16 : 0.2;
        const lift = mobile ? 0.06 : 0.12;
        const insX = lerp((1 - ww) / 2, 0, g) * 100;
        const top = lerp((1 - wh) / 2 - lift, 0, g) * 100;
        const bottom = lerp((1 - wh) / 2 + lift, 0, g) * 100;
        win.style.visibility = skyShown > 0.002 ? "visible" : "hidden";
        win.style.clipPath = `inset(${top}% ${insX}% ${bottom}% ${insX}% round ${lerp(16, 0, g)}px)`;
        if (windowBgRef.current) windowBgRef.current.style.transform = `scale(${lerp(1.18, 1, g)})`;
      }
      const full = skyShown > 0.985;
      setSkyWords((v) => (v === full ? v : full));
      setSlipLive((v) => (v === skyShown > 0.2 ? v : skyShown > 0.2));

      // slip: grows with the window, yaws and bobs, then zooms into its meter
      const slip = slipRef.current;
      if (slip) {
        const yawK = invLerp(0.74, 0.88, p);
        const yaw = reduced ? 0 : lerp(-10, 10, yawK);
        const bob = reduced ? 0 : Math.sin((now / 1000) * 1.6) * 6;
        const zq = Math.pow(invLerp(0.88, 0.97, p), 1.6) * clamp(invLerp(0.9, 1, skyShown));
        const sc = lerp(0.5, 1, g) * (1 + zq * zq * 26);
        slip.style.transform = `translate(-50%,-50%) translateY(${bob}px) perspective(900px) rotateY(${yaw}deg) scale(${sc})`;
        if (blackRef.current) blackRef.current.style.opacity = String(invLerp(0.45, 0.85, zq));
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  const wordStyle = (i: number, on: boolean): React.CSSProperties => ({
    opacity: on ? 1 : 0,
    transform: on ? "none" : "translateY(.35em)",
    filter: on ? "none" : "blur(6px)",
    transition: `opacity .55s ${i * 0.11}s, transform .55s cubic-bezier(.22,1,.36,1) ${i * 0.11}s, filter .55s ${i * 0.11}s`,
  });

  return (
    <section ref={sectionRef} id="parlays" aria-label="Parlays" className="relative h-[1300vh] bg-ink" style={{ ["--cw" as string]: "200" }}>
      <div className="sticky top-0 h-[100svh] overflow-hidden">
        <Aurora intensity={0.22} />

        {/* process block */}
        <div ref={processRef} className="absolute top-[17%] right-4 left-4 z-[4] text-center max-[819px]:top-[15%]">
          <h2 className="font-display text-[clamp(30px,3.35vw,56px)] leading-[1.12] font-medium tracking-[-0.03em] text-white">
            {[LINE1, LINE2].map((line, li) => (
              <span key={li} className="block">
                {line.map((t, wi) => {
                  const idx = li * LINE1.length + wi;
                  if ("chip" in t && t.chip)
                    return (
                      <span key={wi} className="mx-[.14em] inline-block align-[-0.12em]" style={wordStyle(idx, words)}>
                        <Chip size="0.95em" tilt={0} color={CATEGORIES[1]!.accent} deep={CATEGORIES[1]!.deep} />
                      </span>
                    );
                  return (
                    <span key={wi} className={`mr-[.24em] inline-block ${t.g ? "text-white/45" : ""}`} style={wordStyle(idx, words)}>
                      {t.w}
                    </span>
                  );
                })}
              </span>
            ))}
          </h2>
          <p className="text-[clamp(14px,1.2vw,17px)] text-white/65" style={{ ...wordStyle(7, words), marginTop: "1.1em" }}>
            Two to five legs. One ticket. A cash-out value every second.
          </p>
          <Link
            href="/onboarding"
            className="mt-6 inline-flex h-11 items-center gap-2 rounded-full bg-white px-5 text-[15px] font-semibold text-ink transition-transform hover:scale-[1.03]"
            style={wordStyle(8, words)}
          >
            Build a slip
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M3 8h10M9 4l4 4-4 4" />
            </svg>
          </Link>
        </div>

        {/* cards */}
        <div aria-hidden className="absolute inset-0 z-[2]">
          {LEGS.map((l, i) => (
            <div
              key={i}
              ref={(el) => {
                cardRefs.current[i] = el;
              }}
              className="absolute top-0 left-0 overflow-hidden opacity-0 will-change-transform"
              style={{
                width: "calc(var(--cw) * 1px)",
                height: "calc(var(--cw) * 1.32px)",
                margin: "calc(var(--cw) * -0.66px) 0 0 calc(var(--cw) * -0.5px)",
                borderRadius: "calc(var(--cw) * 0.075px)",
                boxShadow: "0 calc(var(--cw) * .03px) calc(var(--cw) * .09px) rgba(0,0,0,.35), inset 0 0 0 1px rgba(255,255,255,.25)",
              }}
            >
              <LegCard
                flood={l.c.flood}
                accent={l.c.accent}
                icon={l.icon}
                category={l.c.label}
                title={l.m.short}
                side={l.side}
                price={cents(l.side === "YES" ? l.m.yes : 1_000_000 - l.m.yes)}
              />
            </div>
          ))}
        </div>

        {/* aurora window with the live slip */}
        <div ref={windowRef} className="invisible absolute inset-0 z-[6] overflow-hidden">
          <div ref={windowBgRef} className="absolute inset-[-4%] bg-[#0b0814]">
            <Aurora intensity={0.85} />
          </div>
          <div ref={slipRef} className="absolute top-[51%] left-1/2 w-[min(88vw,420px)] will-change-transform" style={{ transformOrigin: "50% 86%" }}>
            <ParlaySlip legs={slipLegs} stake={10n * USDC_UNIT} />
          </div>
          <p className="absolute top-[104px] left-[clamp(16px,2.8vw,40px)] font-display text-[clamp(28px,4.2vw,60px)] leading-none font-medium tracking-[-0.03em] text-white max-[819px]:top-[84px]">
            {["Not", "just", "odds"].map((w, i) => (
              <span key={w} className={`mr-[.24em] inline-block ${i < 2 ? "text-white/50" : ""}`} style={wordStyle(i, skyWords)}>
                {w}
              </span>
            ))}
          </p>
          <p className="absolute right-[clamp(16px,2.8vw,40px)] bottom-[46px] text-right font-display text-[clamp(28px,4.2vw,60px)] leading-none font-medium tracking-[-0.03em] text-white max-[819px]:bottom-[28px]">
            {["Positions", "that", "pay", "out", "live"].map((w, i) => (
              <span key={w} className={`mr-[.24em] inline-block ${w === "that" ? "text-white/50" : ""}`} style={wordStyle(i + 4, skyWords)}>
                {w}
              </span>
            ))}
          </p>
        </div>

        <div ref={blackRef} aria-hidden className="pointer-events-none absolute inset-0 z-[8] bg-ink opacity-0" />
      </div>
    </section>
  );
}
