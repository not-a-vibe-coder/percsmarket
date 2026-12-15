"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { CATEGORIES } from "@/content/categories";
import { FEATURED, PREVIEW_MARKETS, marketById } from "@/content/previewMarkets";
import { Chip } from "@/components/objects/Chip";
import { Ticket } from "@/components/objects/Ticket";
import { PixelIcon } from "@/components/pixel/PixelIcon";
import type { PixelIconName } from "@/components/pixel/icons";
import { coinStore } from "@/components/three/coinStore";
import { clamp, easeOutQuad, glide, measuredCurve, mulberry32, softOut } from "@/lib/math";
import { prefersReducedMotion } from "@/lib/useReducedMotion";

/* ------------------------------------------------------------------ layout */

const FRAME_W = 1440;
const FRAME_H = 900;
/** Coin anchor in design px (the WebGL coin is drawn into this box). */
const COIN = { x: 532, y: 128, w: 376 };
const WORD_CAP_Y = 372;

type Layer = "word" | "shadow" | "fruit" | "corner";
const LAYERS: Layer[] = ["word", "shadow", "fruit", "corner"];
const PARALLAX: Record<Layer, number> = { word: 0.4, shadow: 0.3, fruit: 0.55, corner: 0.75 };

interface Piece {
  kind: "chip" | "ticket" | "pixel";
  x: number;
  y: number;
  w: number;
  rot: number;
  layer: "fruit" | "corner";
  /** Which of the category's markets a ticket shows. */
  m?: number;
  side?: "YES" | "NO";
}

const PIECES: Piece[] = [
  { kind: "chip", x: 372, y: 150, w: 112, rot: -12, layer: "fruit" },
  { kind: "ticket", x: 968, y: 206, w: 182, rot: 9, layer: "fruit", m: 1, side: "YES" },
  { kind: "pixel", x: 296, y: 452, w: 92, rot: -8, layer: "fruit" },
  { kind: "chip", x: 1236, y: 430, w: 122, rot: 16, layer: "fruit" },
  { kind: "ticket", x: 952, y: 560, w: 156, rot: -7, layer: "fruit", m: 0, side: "NO" },
  { kind: "chip", x: -24, y: 600, w: 250, rot: 0, layer: "corner" },
  { kind: "ticket", x: 1236, y: 30, w: 240, rot: 14, layer: "corner", m: 0, side: "YES" },
];

const SHADOWS = [
  { cx: 720, cy: 560, w: 300, h: 30 },
  { cx: 344, cy: 300, w: 120, h: 16 },
  { cx: 1296, cy: 600, w: 130, h: 18 },
  { cx: 1030, cy: 720, w: 150, h: 20 },
];

const PIXEL_FOR: Record<string, PixelIconName> = { crypto: "coin", politics: "check", sports: "bolt", culture: "chart" };

/** Blendy's measured coverage curve for the panel wipe. */
const cover = measuredCurve([
  [0, 0], [0.031, 0.006], [0.134, 0.012], [0.206, 0.023], [0.278, 0.047], [0.34, 0.07],
  [0.412, 0.105], [0.485, 0.158], [0.546, 0.246], [0.583, 0.55], [0.62, 0.825], [0.69, 0.9],
  [0.79, 0.94], [0.85, 0.956], [0.93, 0.975], [1, 1],
]);

const WIPE_MS = 970;
const AUTOPLAY_MS = 3200;
const IDLE_AFTER_INTERACTION_MS = 6000;

const cents = (p: number) => `${Math.round(p / 10_000)}¢`;
const u = (n: number) => `calc(var(--u) * ${n})`;

/* --------------------------------------------------------------- component */

export function Hero() {
  const sectionRef = useRef<HTMLElement>(null);
  const slideRefs = useRef<(HTMLDivElement | null)[]>([]);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const underlineRef = useRef<HTMLSpanElement>(null);
  const wordRefs = useRef<(HTMLDivElement | null)[]>([]);

  const [active, setActive] = useState(0);
  const [entered, setEntered] = useState(false);
  const current = useRef(0);
  const busy = useRef(false);
  const lastInteraction = useRef(0);
  const frameW = useRef(FRAME_W);

  /* ---- scale + word fitting ---- */
  const layout = useCallback(() => {
    const sec = sectionRef.current;
    if (!sec) return;
    const W = sec.clientWidth;
    const H = sec.clientHeight;
    const mobile = W <= 820 || H > W;
    const unit = mobile ? Math.min(W / 640, (H - 220) / 620) : Math.min(W / FRAME_W, H / FRAME_H);
    sec.style.setProperty("--u", `${unit}px`);
    sec.style.setProperty("--fy", mobile ? "-10px" : "0px");
    frameW.current = FRAME_W * unit;

    // fit each word: widest allowed is the visible frame width
    const visible = mobile ? Math.min(FRAME_W, W / unit) * 0.84 : 1330;
    const ctx = document.createElement("canvas").getContext("2d")!;
    const family = getComputedStyle(document.documentElement).getPropertyValue("--font-bricolage") || "sans-serif";
    ctx.font = `700 100px ${family}`;
    CATEGORIES.forEach((c, i) => {
      const el = wordRefs.current[i];
      if (!el) return;
      const m = ctx.measureText(c.word);
      const ink100 = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
      let size = 420;
      let track = -0.045;
      if ((ink100 * size) / 100 > visible) {
        track = -0.06;
        size = Math.min(420, (visible * 100) / (ink100 * (1 + track)));
      }
      el.style.fontSize = u(size);
      el.style.letterSpacing = `${track}em`;
    });
  }, []);

  /* ---- underline ---- */
  const moveUnderline = useCallback((i: number) => {
    const tab = tabRefs.current[i];
    const bar = underlineRef.current;
    if (!tab || !bar) return;
    bar.style.width = `${tab.offsetWidth}px`;
    bar.style.transform = `translateX(${tab.offsetLeft}px)`;
  }, []);

  /* ---- coin spin + skin swap ---- */
  const spinCoin = useCallback((to: number, dir: number) => {
    if (prefersReducedMotion()) {
      coinStore.skin = to;
      return;
    }
    const from = coinStore.heroSpin;
    const start = performance.now();
    let swapped = false;
    const step = (now: number) => {
      const k = clamp((now - start) / 900);
      const e = glide(k);
      coinStore.heroSpin = from + 360 * dir * e;
      if (!swapped && e >= 0.25) {
        coinStore.skin = to;
        swapped = true;
      }
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }, []);

  /* ---- panel wipe ---- */
  const goTo = useCallback(
    (to: number, dir: 1 | -1) => {
      const from = current.current;
      if (busy.current || to === from) return;
      const A = slideRefs.current[from]!;
      const B = slideRefs.current[to]!;
      setActive(to);
      document.documentElement.style.setProperty("--flood", CATEGORIES[to]!.flood);
      moveUnderline(to);
      spinCoin(to, dir);

      const finish = () => {
        slideRefs.current.forEach((s, i) => {
          if (!s) return;
          s.style.clipPath = "";
          s.style.zIndex = i === to ? "2" : "0";
          s.style.visibility = i === to ? "visible" : "hidden";
          s.querySelectorAll<HTMLElement>("[data-layer]").forEach((l) => (l.style.transform = ""));
        });
        current.current = to;
        busy.current = false;
      };

      if (prefersReducedMotion()) return finish();

      busy.current = true;
      B.style.visibility = "visible";
      B.style.zIndex = "1";
      A.style.zIndex = "2";
      const fw = frameW.current;
      const aLayers = [...A.querySelectorAll<HTMLElement>("[data-layer]")];
      const bLayers = [...B.querySelectorAll<HTMLElement>("[data-layer]")];
      const start = performance.now();

      const step = (now: number) => {
        const t = (now - start) / WIPE_MS;
        const c = cover(clamp(t));
        A.style.clipPath = dir > 0 ? `inset(0 ${c * 100}% 0 0)` : `inset(0 0 0 ${c * 100}%)`;
        aLayers.forEach((l) => (l.style.transform = `translate3d(${-dir * c * 0.14 * fw}px,0,0)`));
        const k = easeOutQuad(clamp((t - 0.5) / 0.42));
        bLayers.forEach((l) => {
          const f = PARALLAX[l.dataset.layer as Layer];
          l.style.transform = `translate3d(${dir * (1 - k) * f * fw}px,0,0)`;
        });
        if (t < 1 || k < 1) requestAnimationFrame(step);
        else finish();
      };
      requestAnimationFrame(step);
    },
    [moveUnderline, spinCoin],
  );

  const next = useCallback(() => goTo((current.current + 1) % CATEGORIES.length, 1), [goTo]);
  const prev = useCallback(() => goTo((current.current + CATEGORIES.length - 1) % CATEGORIES.length, -1), [goTo]);
  const touch = () => (lastInteraction.current = performance.now());

  /* ---- mount: layout, fonts, resize ---- */
  useEffect(() => {
    layout();
    moveUnderline(0);
    document.documentElement.style.setProperty("--flood", CATEGORIES[0]!.flood);
    document.fonts.ready.then(() => {
      layout();
      moveUnderline(current.current);
    });
    const onResize = () => {
      layout();
      moveUnderline(current.current);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [layout, moveUnderline]);

  /* ---- opening sequence, after the intro overlay ---- */
  useEffect(() => {
    const play = () => {
      setEntered(true);
      if (prefersReducedMotion()) return;
      const slide = slideRefs.current[0];
      if (!slide) return;
      const fw = frameW.current;
      slide.querySelectorAll<HTMLElement>("[data-layer]").forEach((l) => {
        const f = PARALLAX[l.dataset.layer as Layer];
        l.animate([{ transform: `translate3d(${f * fw}px,0,0)` }, { transform: "translate3d(0,0,0)" }], {
          duration: 900,
          easing: "cubic-bezier(0.22, 0.8, 0.3, 1)",
        });
      });
      const from = coinStore.heroSpin - 540;
      const start = performance.now();
      const spin = (now: number) => {
        const k = clamp((now - start) / 1400);
        coinStore.heroSpin = from + 540 * softOut(k);
        if (k < 1) requestAnimationFrame(spin);
      };
      requestAnimationFrame(spin);
    };
    if ((window as { __percsIntroDone?: boolean }).__percsIntroDone) play();
    else window.addEventListener("percsmarket:intro-done", play, { once: true });
    return () => window.removeEventListener("percsmarket:intro-done", play);
  }, []);

  /* ---- autoplay ---- */
  useEffect(() => {
    if (!entered) return;
    const id = window.setInterval(() => {
      if (document.hidden) return;
      if (performance.now() - lastInteraction.current < IDLE_AFTER_INTERACTION_MS) return;
      const r = sectionRef.current?.getBoundingClientRect();
      if (!r || r.bottom < window.innerHeight * 0.6) return;
      next();
    }, AUTOPLAY_MS);
    return () => window.clearInterval(id);
  }, [entered, next]);

  /* ---- keys ---- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const r = sectionRef.current?.getBoundingClientRect();
      if (!r || r.bottom < window.innerHeight * 0.5) return;
      if (e.key === "ArrowRight") (touch(), next());
      if (e.key === "ArrowLeft") (touch(), prev());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [next, prev]);

  /* ---- swipe ---- */
  const down = useRef<{ x: number; y: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => (down.current = { x: e.clientX, y: e.clientY });
  const onPointerUp = (e: React.PointerEvent) => {
    const d = down.current;
    down.current = null;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
      touch();
      if (dx < 0) next();
      else prev();
    }
  };

  const market = marketById(FEATURED[CATEGORIES[active]!.id]);

  return (
    <section
      ref={sectionRef}
      id="hero"
      aria-label="Markets by category"
      className="relative h-[100svh] min-h-[560px] touch-pan-y overflow-hidden select-none"
      style={{ background: CATEGORIES[active]!.flood, ["--u" as string]: "1px", ["--fy" as string]: "0px" }}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
    >
      {/* slides */}
      {CATEGORIES.map((c, i) => {
        const markets = PREVIEW_MARKETS.filter((m) => m.category === c.id);
        const rnd = mulberry32(i * 97 + 13);
        return (
          <div
            key={c.id}
            ref={(el) => {
              slideRefs.current[i] = el;
            }}
            className="absolute inset-0 overflow-hidden"
            style={{ background: c.flood, zIndex: i === 0 ? 2 : 0, visibility: i === 0 ? "visible" : "hidden" }}
            aria-hidden={i !== active}
          >
            <div
              className="absolute"
              style={{
                left: `calc(50% - ${u(FRAME_W / 2)})`,
                top: `calc(50% - ${u(FRAME_H / 2)} + var(--fy))`,
                width: u(FRAME_W),
                height: u(FRAME_H),
              }}
            >
              {/* word */}
              <div data-layer="word" className="absolute inset-0 will-change-transform">
                <div
                  ref={(el) => {
                    wordRefs.current[i] = el;
                  }}
                  className="absolute right-0 left-0 text-center font-display leading-[0.8] font-bold whitespace-nowrap text-white"
                  style={{ top: u(WORD_CAP_Y), transform: "translateY(-50%)", fontSize: u(420), textShadow: "0 0.02em 0.06em rgba(0,0,0,.08)" }}
                >
                  {c.word}
                </div>
              </div>

              {/* floor shadows */}
              <div data-layer="shadow" className="absolute inset-0 will-change-transform">
                {SHADOWS.map((s, k) => (
                  <span
                    key={k}
                    className="absolute rounded-full"
                    style={{
                      left: u(s.cx - s.w / 2),
                      top: u(s.cy - s.h / 2),
                      width: u(s.w),
                      height: u(s.h),
                      background: "radial-gradient(closest-side, rgba(10,4,24,.32), transparent)",
                      filter: `blur(${u(4)})`,
                    }}
                  />
                ))}
              </div>

              {(["fruit", "corner"] as const).map((layer) => (
                <div key={layer} data-layer={layer} className="pointer-events-none absolute inset-0 will-change-transform">
                  {PIECES.filter((p) => p.layer === layer).map((p, k) => {
                    const dur = 3.2 + rnd() * 1.8;
                    const delay = -rnd() * 4;
                    const m = markets[p.m ?? 0] ?? markets[0]!;
                    return (
                      <div
                        key={k}
                        className="absolute"
                        style={{ left: u(p.x), top: u(p.y), width: u(p.w), filter: layer === "corner" ? `blur(${u(9)})` : undefined }}
                      >
                        <div
                          className="hero-bob"
                          style={{ ["--rot" as string]: `${p.rot}deg`, animationDuration: `${dur}s`, animationDelay: `${delay}s` }}
                        >
                          {p.kind === "chip" && <Chip size={u(p.w)} color={c.accent} deep={c.deep} />}
                          {p.kind === "pixel" && <PixelIcon name={PIXEL_FOR[c.id]!} size="100%" />}
                          {p.kind === "ticket" && (
                            <Ticket
                              width={u(p.w)}
                              leg={`LEG ${k + 1}`}
                              title={m.short}
                              side={p.side ?? "YES"}
                              price={cents(p.side === "NO" ? 1_000_000 - m.yes : m.yes)}
                              accent="#ffffff"
                            />
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        );
      })}

      {/* coin anchor: the WebGL coin is drawn into this box */}
      <div
        data-coin-anchor="hero"
        aria-hidden
        className="pointer-events-none absolute z-[4]"
        style={{
          left: `calc(50% - ${u(FRAME_W / 2 - COIN.x)})`,
          top: `calc(50% - ${u(FRAME_H / 2 - COIN.y)} + var(--fy))`,
          width: u(COIN.w),
          height: u(COIN.w),
        }}
      />

      {/* category tabs */}
      <div className={`hero-rise absolute inset-x-0 top-[86px] z-[50] flex justify-center max-[820px]:top-[68px] ${entered ? "is-in" : ""}`} style={{ ["--d" as string]: "330ms" }}>
        <div className="relative flex gap-[clamp(18px,5vw,72px)] text-[clamp(14px,1.45vw,20px)] font-medium text-white" role="tablist" aria-label="Category">
          {CATEGORIES.map((c, i) => (
            <button
              key={c.id}
              ref={(el) => {
                tabRefs.current[i] = el;
              }}
              role="tab"
              aria-selected={i === active}
              className="cursor-pointer py-1.5 text-white [text-shadow:0_1px_6px_rgba(20,8,40,.25)]"
              onClick={() => {
                touch();
                if (i !== current.current) goTo(i, i > current.current ? 1 : -1);
              }}
            >
              {c.label}
            </button>
          ))}
          <span
            ref={underlineRef}
            aria-hidden
            className="absolute -bottom-0.5 left-0 h-[2px] rounded-full bg-white transition-[transform,width] duration-[600ms] ease-[cubic-bezier(.65,0,.35,1)]"
          />
        </div>
      </div>

      {/* featured market + trade */}
      <div
        className={`hero-rise absolute inset-x-0 bottom-[max(28px,4.2vh)] z-[50] mx-auto w-[min(92vw,560px)] text-center max-[820px]:bottom-[88px] ${entered ? "is-in" : ""}`}
        style={{ ["--d" as string]: "570ms" }}
      >
        <p key={market.id} className="hero-swap mb-3 text-[clamp(14px,1.35vw,18px)] leading-snug font-medium text-white/90 [text-shadow:0_1px_6px_rgba(20,8,40,.25)]">
          {market.question}
        </p>
        <div className="flex items-center justify-center gap-2.5">
          <Link href="/onboarding" className="pm-fill pm-fill-light glass rounded-full px-5 py-2.5 text-[13px] font-semibold tracking-[0.14em] text-white uppercase">
            Yes <span className="num ml-1 text-[#bbf7d0]">{cents(market.yes)}</span>
          </Link>
          <Link href="/onboarding" className="pm-fill pm-fill-light glass rounded-full px-5 py-2.5 text-[13px] font-semibold tracking-[0.14em] text-white uppercase">
            No <span className="num ml-1 text-[#fecdd3]">{cents(1_000_000 - market.yes)}</span>
          </Link>
        </div>
      </div>

      {/* arrows */}
      {(
        [
          ["prev", "Previous category", "M24 14H4 M12 6l-8 8 8 8", "left-[clamp(8px,2.5vw,36px)]", "490ms", prev],
          ["next", "Next category", "M4 14h20 M16 6l8 8-8 8", "right-[clamp(8px,2.5vw,36px)]", "650ms", next],
        ] as const
      ).map(([k, label, d, pos, delay, fn]) => (
        <button
          key={k}
          aria-label={label}
          className={`hero-rise absolute bottom-[max(24px,3.4vh)] z-[50] grid size-[52px] cursor-pointer place-items-center text-white max-[820px]:size-12 ${pos} ${entered ? "is-in" : ""}`}
          style={{ ["--d" as string]: delay }}
          onClick={() => {
            touch();
            fn();
          }}
        >
          <svg width="28" height="28" viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d={d} />
          </svg>
        </button>
      ))}

      <style>{`
        .hero-bob{animation:hero-bob 4s ease-in-out infinite alternate;transform:rotate(var(--rot))}
        @keyframes hero-bob{from{transform:translateY(calc(var(--u) * -7)) rotate(calc(var(--rot) - 3deg))}to{transform:translateY(calc(var(--u) * 7)) rotate(calc(var(--rot) + 3deg))}}
        .hero-rise{opacity:0;translate:0 14px;transition:opacity 1s cubic-bezier(.22,.8,.3,1) var(--d,0ms),translate 1s cubic-bezier(.22,.8,.3,1) var(--d,0ms)}
        .hero-rise.is-in{opacity:1;translate:0 0}
        .hero-swap{animation:hero-swap .6s cubic-bezier(.22,1,.36,1)}
        @keyframes hero-swap{from{opacity:0;translate:0 12px}to{opacity:1;translate:0 0}}
        @media (prefers-reduced-motion: reduce){.hero-bob{animation:none}.hero-rise{opacity:1;translate:none}}
      `}</style>
    </section>
  );
}
