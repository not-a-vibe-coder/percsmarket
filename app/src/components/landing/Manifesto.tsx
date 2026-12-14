"use client";

import { useEffect, useRef } from "react";
import { CATEGORIES } from "@/content/categories";
import { Chip } from "@/components/objects/Chip";
import { PixelIcon } from "@/components/pixel/PixelIcon";
import type { PixelIconName } from "@/components/pixel/icons";
import { clamp } from "@/lib/math";
import { prefersReducedMotion } from "@/lib/useReducedMotion";

type Item =
  | { t: "word"; w: string; g?: boolean }
  | { t: "label"; w: string; bg: string; rot: number; small?: boolean; dot?: boolean }
  | { t: "stack"; a: { w: string; bg: string; rot: number }; b: { w: string; bg: string; rot: number } }
  | { t: "chip"; size: number; rot: number; cat: number }
  | { t: "pixel"; name: PixelIconName; size: number; rot: number }
  | { t: "spark" };

const LILAC = "#c4b5fd", ROSE = "#f9a8d4", ICE = "#a5f3fc", HONEY = "#fcd34d";
const w = (s: string, g?: boolean): Item => ({ t: "word", w: s, g });

const TRACK: Item[] = [
  { t: "chip", size: 1.2, rot: -12, cat: 0 },
  w("Every", true),
  { t: "stack", a: { w: "belief", bg: HONEY, rot: -8 }, b: { w: "is a position", bg: LILAC, rot: 6 } },
  w("you"),
  w("can"),
  w("lever,"),
  { t: "spark" },
  { t: "pixel", name: "hourglass", size: 0.8, rot: 8 },
  w("pledge"),
  w("–", true),
  w("and", true),
  { t: "label", w: "stack", bg: ROSE, rot: -8, dot: true },
  { t: "chip", size: 1, rot: 10, cat: 1 },
  { t: "pixel", name: "ticket", size: 0.7, rot: -6 },
  { t: "spark" },
  { t: "label", w: "cash out", bg: ICE, rot: 3 },
  w("while", true),
  w("the", true),
  { t: "label", w: "odds", bg: HONEY, rot: -10 },
  { t: "pixel", name: "chart", size: 0.8, rot: 0 },
  w("are"),
  w("still"),
  w("moving."),
  w("Leverage", true),
  w("decays", true),
  w("to", true),
  { t: "chip", size: 0.9, rot: -8, cat: 2 },
  w("1x"),
  w("before"),
  w("the"),
  w("verdict,"),
  w("so", true),
  w("the", true),
  w("book"),
  w("stays"),
  w("solvent."),
  { t: "chip", size: 1.1, rot: 14, cat: 3 },
];

const SPARK = "M10 0c.8 5.6 3.6 8.6 10 10-6.4 1.4-9.2 4.4-10 10-.8-5.6-3.6-8.6-10-10 6.4-1.4 9.2-4.4 10-10z";

function Label({ w: text, bg, rot, small, dot }: { w: string; bg: string; rot: number; small?: boolean; dot?: boolean }) {
  return (
    <span
      className="relative inline-block rounded-[.16em] font-display font-semibold text-ink"
      style={{
        background: bg,
        fontSize: small ? ".24em" : ".42em",
        padding: small ? ".3em .6em" : ".28em .62em .3em",
        transform: `rotate(${rot}deg)`,
        boxShadow: "0 .12em .3em rgba(0,0,0,.35)",
        letterSpacing: "-0.02em",
      }}
    >
      {text}
      {dot && <span className="absolute -top-[.12em] -right-[.12em] size-[.3em] rounded-full bg-ink ring-2 ring-white/80" />}
    </span>
  );
}

/**
 * One line of manifesto scrolling sideways on a black stage. Letters drop in
 * and stickers spring in as each item crosses 86% of the viewport.
 */
export function Manifesto() {
  const sectionRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const sec = sectionRef.current!;
    const track = trackRef.current!;
    const reduced = prefersReducedMotion();
    const items = [...track.querySelectorAll<HTMLElement>("[data-item]")];
    const revealed = new Set<HTMLElement>();
    if (reduced) items.forEach((el) => el.classList.add("is-in"));

    let raf = 0;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const W = window.innerWidth, H = window.innerHeight;
      const mobile = W < 820 && W < H * 1.1;
      const r = sec.getBoundingClientRect();
      if (r.bottom < 0 || r.top > H) return;
      const mp = clamp(-r.top / (r.height - H));
      const startX = W * (mobile ? 0.08 : 0.06);
      const endX = -(track.scrollWidth - W * 0.9);
      track.style.transform = `translate3d(${startX + (endX - startX) * mp}px,-50%,0)`;
      if (reduced || r.top > H * 0.2) return;
      const edge = W * (mobile ? 0.92 : 0.86);
      for (const el of items) {
        if (revealed.has(el)) continue;
        if (el.getBoundingClientRect().left < edge) {
          revealed.add(el);
          el.classList.add("is-in");
        }
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <section ref={sectionRef} id="manifesto" aria-label="Why Percsmarket" className="relative h-[450vh] bg-ink">
      <div className="sticky top-0 h-[100svh] overflow-hidden">
        <div
          ref={trackRef}
          className="absolute top-1/2 left-0 flex items-center font-display text-[min(5vw,10vh)] font-medium whitespace-nowrap text-white will-change-transform max-[819px]:text-[min(11vw,7.5vh)]"
          style={{ gap: ".32em", letterSpacing: "-0.03em" }}
        >
          {/* intro block */}
          <div data-item className="relative mr-[.6em] grid gap-[.26em] text-[.72em] leading-none" aria-label="Prediction markets that move capital.">
            <span>
              <span className="mf-chars text-[#6E7180]">{split("Prediction")}</span> <span className="mf-chars">{split("markets")}</span>
            </span>
            <span>
              <span className="mf-chars">{split("that move")}</span> <span className="mf-chars text-[#6E7180]">{split("capital.")}</span>
            </span>
            <span className="mf-pop absolute -top-[.95em] left-0" style={{ ["--r" as string]: "-6deg" }}>
              <Label w="on Solana" bg={LILAC} rot={0} small />
            </span>
            <span className="mf-pop absolute -top-[1.1em] left-[3.4em]" style={{ ["--r" as string]: "-4deg" }}>
              <Label w="bonded launches" bg={ROSE} rot={0} small />
            </span>
            <span className="mf-pop absolute -bottom-[1em] left-[.6em]" style={{ ["--r" as string]: "4deg" }}>
              <Label w="Solflare first" bg={ICE} rot={0} small />
            </span>
          </div>

          {TRACK.map((it, i) => {
            if (it.t === "word")
              return (
                <span key={i} data-item className={`mf-chars ${it.g ? "text-[#6E7180]" : ""}`}>
                  {split(it.w)}
                </span>
              );
            if (it.t === "label")
              return (
                <span key={i} data-item className="mf-pop" style={{ ["--r" as string]: `${it.rot}deg` }}>
                  <Label {...it} rot={0} />
                </span>
              );
            if (it.t === "stack")
              return (
                <span key={i} data-item className="mf-pop grid justify-items-start gap-[.06em]" style={{ ["--r" as string]: "0deg" }}>
                  <Label {...it.a} />
                  <Label {...it.b} small />
                </span>
              );
            if (it.t === "chip") {
              const c = CATEGORIES[it.cat]!;
              return (
                <span key={i} data-item className="mf-pop" style={{ ["--r" as string]: `${it.rot}deg` }}>
                  <Chip size={`${it.size}em`} tilt={40} color={c.accent} deep={c.deep} />
                </span>
              );
            }
            if (it.t === "pixel")
              return (
                <span key={i} data-item className="mf-pop" style={{ ["--r" as string]: `${it.rot}deg` }}>
                  <PixelIcon name={it.name} size={`${it.size}em`} />
                </span>
              );
            return (
              <span key={i} data-item className="mf-pop" style={{ ["--r" as string]: "0deg" }}>
                <svg viewBox="0 0 20 20" width=".34em" height=".34em" fill="#F4E3D3" aria-hidden>
                  <path d={SPARK} />
                </svg>
              </span>
            );
          })}
          <span className="w-[30vw] shrink-0" />
        </div>
      </div>
      <style>{`
        .mf-chars>span{display:inline-block;opacity:0;transform:translateY(.55em) rotate(14deg);transform-origin:0 100%;transition:opacity .5s cubic-bezier(.22,1,.36,1),transform .5s cubic-bezier(.22,1,.36,1)}
        .is-in .mf-chars>span,.mf-chars.is-in>span{opacity:1;transform:none}
        .mf-pop{display:inline-block;transform:scale(0) rotate(-14deg);transition:transform .5s cubic-bezier(.34,1.56,.64,1) .12s}
        .mf-pop.is-in,.is-in .mf-pop{transform:scale(1) rotate(var(--r))}
      `}</style>
    </section>
  );
}

function split(s: string) {
  return [...s].map((ch, i) => (
    <span key={i} style={{ transitionDelay: `${i * 35}ms` }}>
      {ch === " " ? " " : ch}
    </span>
  ));
}
