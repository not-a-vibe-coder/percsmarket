"use client";

import { useEffect, useRef, useState } from "react";
import { Aurora } from "@/components/fx/Aurora";
import { LogoMark } from "@/components/brand/Logo";
import { PixelIcon } from "@/components/pixel/PixelIcon";
import { PIXEL_ORDER } from "@/components/pixel/icons";
import { clamp } from "@/lib/math";
import { prefersReducedMotion } from "@/lib/useReducedMotion";

const PHRASE = "Belief is capital";
const LETTERS = [...PHRASE];
const ICONS = PIXEL_ORDER.length;

/** Toss path for the pixel coin: [t (s), x % of W, y % of H]. Lands on the first icon slot. */
const PATH: Array<[number, number, number]> = [
  [0.2, -4, 78],
  [0.34, 6, 70],
  [0.5, 17, 56],
  [0.62, 26, 44],
  [0.74, 33, 38],
  [0.84, 36, 44],
  [0.92, 32, 49],
];
const LAND_T = 1.12;
const MORPH_START = 1.65;
const STEP = 0.11;
const EXIT_T = MORPH_START + LETTERS.length * STEP + 1.25;

function catmull(p0: number, p1: number, p2: number, p3: number, t: number) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

function done() {
  const w = window as { __percsIntroDone?: boolean };
  if (w.__percsIntroDone) return;
  w.__percsIntroDone = true;
  window.dispatchEvent(new Event("percsmarket:intro-done"));
}

/**
 * Opening overlay. A pixel coin is tossed in on a looping arc and lands as the
 * first of seven pixel icons; the icons are then consumed one by one as the
 * phrase writes itself, and the overlay wipes up into the hero.
 * Plays once per session; reduced-motion users skip straight to the page.
 *
 * Before hydration the server-rendered overlay only shows a pulsing mark (no
 * dead controls), a CSS failsafe removes it after 10s even if JS never runs,
 * and the intro is skipped when hydration itself took longer than 6s.
 */
export function Intro() {
  const [show, setShow] = useState(true);
  const [letters, setLetters] = useState(0);
  const [iconsIn, setIconsIn] = useState(0);
  const [tagline, setTagline] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [ready, setReady] = useState(false);
  const tossRef = useRef<HTMLDivElement>(null);
  const slotRef = useRef<HTMLSpanElement>(null);
  const skipRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (prefersReducedMotion() || sessionStorage.getItem("percsmarket:intro") === "1" || performance.now() > 6000) {
      setShow(false);
      done();
      return;
    }
    setReady(true);
    document.documentElement.style.overflow = "hidden";

    let raf = 0;
    let exitAt = EXIT_T;
    let exited = false;
    const t0 = performance.now();

    const exit = () => {
      if (exited) return;
      exited = true;
      // mark as seen only once it has really played (dev StrictMode runs effects twice)
      sessionStorage.setItem("percsmarket:intro", "1");
      setExiting(true);
      done();
      document.documentElement.style.overflow = "";
      window.setTimeout(() => setShow(false), 1000);
    };
    skipRef.current = () => {
      setLetters(LETTERS.length);
      setIconsIn(ICONS);
      exitAt = 0;
    };

    const frame = (now: number) => {
      const t = (now - t0) / 1000;
      const toss = tossRef.current;
      const slot = slotRef.current;

      // coin toss
      if (toss && slot && t < LAND_T + 0.08) {
        const W = window.innerWidth, H = window.innerHeight;
        const sr = slot.getBoundingClientRect();
        const pts: Array<[number, number, number]> = [...PATH, [LAND_T, ((sr.left + sr.width / 2) / W) * 100, ((sr.top + sr.height / 2) / H) * 100]];
        let i = 0;
        while (i < pts.length - 2 && t > pts[i + 1]![0]) i++;
        const a = pts[Math.max(0, i - 1)]!, b = pts[i]!, c = pts[i + 1]!, d = pts[Math.min(pts.length - 1, i + 2)]!;
        const k = clamp((t - b[0]) / (c[0] - b[0]));
        const x = catmull(a[1], b[1], c[1], d[1], k);
        const y = catmull(a[2], b[2], c[2], d[2], k);
        const flip = Math.cos(t * 16);
        const visible = t >= PATH[0]![0];
        const landing = clamp((t - LAND_T) / 0.08);
        toss.style.opacity = visible ? String(1 - landing) : "0";
        toss.style.transform = `translate(${(x / 100) * W}px, ${(y / 100) * H}px) translate(-50%,-50%) scale(${(1 - landing * 0.4) * Math.max(0.15, Math.abs(flip))}, 1)`;
      }

      // icons pop in after the coin lands
      if (t >= LAND_T) {
        const n = 1 + Math.floor(clamp((t - LAND_T) / (0.07 * (ICONS - 1))) * (ICONS - 1));
        setIconsIn((v) => (v === n ? v : n));
      }

      // morph: one letter per step
      if (t >= MORPH_START) {
        const n = Math.min(LETTERS.length, Math.floor((t - MORPH_START) / STEP) + 1);
        setLetters((v) => (v === n ? v : n));
        if (n === LETTERS.length && t > MORPH_START + LETTERS.length * STEP + 0.35) setTagline(true);
      }

      if (t >= exitAt) exit();
      if (!exited) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    const failsafe = window.setTimeout(exit, 9000);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(failsafe);
      document.documentElement.style.overflow = "";
    };
  }, []);

  if (!show) return null;

  const lettersLeft = LETTERS.length - letters;
  const iconsLeft = Math.ceil((ICONS * lettersLeft) / LETTERS.length);
  const consumed = ICONS - iconsLeft;

  return (
    <div
      className={`fixed inset-0 z-[100] overflow-hidden bg-ink ${ready ? "" : "intro-failsafe"}`}
      style={{
        clipPath: exiting ? "inset(0 0 100% 0 round 0 0 28px 28px)" : "inset(0 0 0% 0 round 0)",
        transition: "clip-path 1s cubic-bezier(.65,0,.35,1)",
      }}
    >
      <Aurora intensity={0.38} />
      {!ready && (
        <div className="absolute inset-0 grid place-items-center text-white/80">
          <LogoMark size={44} className="intro-pulse" />
        </div>
      )}
      {ready && <button
        onClick={() => skipRef.current()}
        className="glass absolute top-6 right-6 z-10 h-9 cursor-pointer rounded-full px-4 font-mono text-[11px] tracking-[0.14em] text-white/85 uppercase"
      >
        Skip intro
      </button>}
      <style>{`
        .intro-pulse{animation:intro-pulse 1.1s ease-in-out infinite alternate}
        @keyframes intro-pulse{from{opacity:.35;transform:scale(.92) rotate(-8deg)}to{opacity:1;transform:scale(1.04) rotate(4deg)}}
        .intro-failsafe{animation:intro-gone .6s ease 10s forwards}
        @keyframes intro-gone{to{opacity:0;visibility:hidden;pointer-events:none}}
      `}</style>

      <div
        role="heading"
        aria-level={1}
        aria-label={PHRASE}
        className="absolute top-[44%] left-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center font-display font-semibold whitespace-nowrap text-white"
        style={{ fontSize: "min(8.4vw, 13vh)", letterSpacing: "-0.045em", lineHeight: 1 }}
      >
        {LETTERS.map((ch, i) => (
          <span
            key={i}
            aria-hidden
            className="inline-block overflow-hidden"
            style={{
              maxWidth: i < letters ? "1em" : "0",
              clipPath: i < letters ? "inset(-20% 0 -20% 0)" : "inset(-20% 100% -20% 0)",
              transition: `max-width .34s cubic-bezier(.25,.75,.2,1), clip-path .3s cubic-bezier(.25,.75,.2,1) .04s`,
            }}
          >
            {ch === " " ? " " : ch}
          </span>
        ))}
        <span
          aria-hidden
          className="inline-block transition-[max-width,margin] duration-300"
          style={{ maxWidth: iconsLeft ? "1em" : 0, width: "0.32em" }}
        />
        {PIXEL_ORDER.map((name, i) => {
          const gone = i < consumed;
          return (
            <span
              key={name}
              ref={i === 0 ? slotRef : undefined}
              aria-hidden
              className="inline-flex justify-center"
              style={{
                width: gone ? 0 : "0.62em",
                marginRight: gone ? 0 : "0.12em",
                transition: "width .3s cubic-bezier(.25,.75,.2,1) .12s, margin .3s cubic-bezier(.25,.75,.2,1) .12s",
              }}
            >
              <span
                className="inline-block"
                style={{
                  opacity: i < iconsIn && !gone ? 1 : 0,
                  transform: gone
                    ? "scale(1.25, .16) rotate(-90deg)"
                    : i < iconsIn
                      ? "scale(1)"
                      : "scale(.3)",
                  filter: gone ? "brightness(3)" : "none",
                  transition: gone
                    ? "transform .22s cubic-bezier(.45,0,.75,.3), opacity .2s linear .08s, filter .15s"
                    : "transform .32s cubic-bezier(.34,1.56,.64,1), opacity .12s linear",
                }}
              >
                <PixelIcon name={name} size="0.62em" />
              </span>
            </span>
          );
        })}
      </div>

      <p
        className="absolute top-[calc(44%+min(7vw,10vh))] left-1/2 w-[90vw] -translate-x-1/2 text-center font-mono text-[clamp(11px,1.1vw,14px)] tracking-[0.16em] text-white/70 uppercase"
        style={{ opacity: tagline ? 1 : 0, translate: tagline ? "0 0" : "0 10px", transition: "opacity .6s, translate .8s cubic-bezier(.22,1,.36,1)" }}
      >
        Leverage that decays · Collateral that compounds · Parlays that cash out live
      </p>

      <div ref={tossRef} aria-hidden className="pointer-events-none absolute top-0 left-0 opacity-0" style={{ fontSize: "min(8.4vw, 13vh)" }}>
        <PixelIcon name="coin" size="0.62em" />
      </div>
    </div>
  );
}
