"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CATEGORIES } from "@/content/categories";
import { FEATURED, marketById } from "@/content/previewMarkets";
import { Chip } from "@/components/objects/Chip";
import { coinStore } from "@/components/three/coinStore";
import { useLenis } from "@/components/providers/SmoothScroll";

const cents = (p: number) => `${Math.round(p / 10_000)}¢`;
const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : `$${(n / 1e3).toFixed(1)}k`);
const left = (h: number) => (h >= 48 ? `${Math.round(h / 24)}d left` : `${h}h left`);

/** Reveal once when the element is 18% in view. */
function useInView<T extends Element>(threshold = 0.18) {
  const ref = useRef<T>(null);
  const [inView, set] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e?.isIntersecting && (set(true), io.disconnect()), { threshold });
    io.observe(el);
    return () => io.disconnect();
  }, [threshold]);
  return [ref, inView] as const;
}

export function MarketsGrid() {
  const [live, setLive] = useState(0);
  const [headRef, headIn] = useInView<HTMLDivElement>();
  const [gridRef, gridIn] = useInView<HTMLDivElement>(0.12);
  const stripRef = useRef<HTMLDivElement>(null);
  const centred = useRef(false);
  const lenis = useLenis();

  // follow the hero's category; the coin lands on that card
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      setLive((v) => (v === coinStore.skin ? v : coinStore.skin));
      // phones: centre the live card in the strip the first time the grid arrives
      const strip = stripRef.current;
      if (!centred.current && strip && window.innerWidth < 820) {
        const r = strip.getBoundingClientRect();
        if (r.top < window.innerHeight) {
          centred.current = true;
          const card = strip.children[coinStore.skin] as HTMLElement | undefined;
          if (card) strip.scrollTo({ left: card.offsetLeft - (strip.clientWidth - card.clientWidth) / 2, behavior: "smooth" });
        }
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const tilt = (e: React.PointerEvent<HTMLElement>, i: number) => {
    if (e.pointerType !== "mouse") return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    e.currentTarget.style.transform = `translateY(-8px) rotateX(${-y * 12}deg) rotateY(${x * 12}deg)`;
    if (i === live) {
      coinStore.tiltX = x;
      coinStore.tiltY = y;
    }
  };
  const untilt = (e: React.PointerEvent<HTMLElement>) => {
    e.currentTarget.style.transform = "";
    coinStore.tiltX = coinStore.tiltY = 0;
  };
  const poke = () => {
    const start = performance.now();
    const keys: Array<[number, number, number]> = [
      [0, 1, 1],
      [0.3, 1.08, 0.92],
      [0.6, 0.97, 1.04],
      [1, 1, 1],
    ];
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 500);
      let i = 1;
      while (i < keys.length - 1 && t > keys[i]![0]) i++;
      const [t0, x0, y0] = keys[i - 1]!;
      const [t1, x1, y1] = keys[i]!;
      const k = (t - t0) / (t1 - t0);
      coinStore.squash = [x0 + (x1 - x0) * k, y0 + (y1 - y0) * k];
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };

  return (
    <section id="markets" data-nav-light aria-label="Featured markets" className="relative bg-cream px-[clamp(16px,2.7vw,40px)] pt-[clamp(72px,6.6vw,96px)] pb-[clamp(64px,5.5vw,80px)] text-ink">
      <div ref={headRef} className="relative flex flex-wrap items-end justify-between gap-6">
        <h2 className="font-display text-[clamp(56px,6.5vw,94px)] leading-[0.86] font-bold tracking-[-0.045em] uppercase">
          {["Pick a", "side"].map((line, i) => (
            <span key={line} className="block overflow-hidden pb-[0.04em]">
              <span
                className="block transition-transform duration-1000 ease-[cubic-bezier(.22,.8,.24,1)]"
                style={{ transform: headIn ? "translateY(0)" : "translateY(105%)", transitionDelay: `${i * 80}ms` }}
              >
                {line}
              </span>
            </span>
          ))}
        </h2>
        <p
          className="max-w-[340px] font-mono text-[clamp(13px,1.05vw,15px)] leading-[1.45] text-ink/70 transition-[opacity,translate] duration-1000"
          style={{ opacity: headIn ? 1 : 0, translate: headIn ? "0 0" : "0 24px" }}
        >
          Every market mints a YES and a NO token. Buy spot, go leveraged, or drop it on a parlay slip.
          <span className="mt-2 block text-[11px] tracking-[0.14em] text-ink/45 uppercase">Preview markets · live data soon</span>
        </p>
      </div>

      <div
        ref={(el) => {
          (gridRef as React.MutableRefObject<HTMLDivElement | null>).current = el;
          stripRef.current = el;
        }}
        className="mt-8 grid grid-cols-4 gap-[clamp(10px,1.25vw,18px)] [perspective:1200px] max-[1100px]:grid-cols-2 max-[819px]:-mx-4 max-[819px]:flex max-[819px]:snap-x max-[819px]:snap-mandatory max-[819px]:overflow-x-auto max-[819px]:px-4 max-[819px]:pb-2"
      >
        {CATEGORIES.map((c, i) => {
          const m = marketById(FEATURED[c.id]);
          const isLive = i === live;
          return (
            <article
              key={c.id}
              onPointerMove={(e) => tilt(e, i)}
              onPointerLeave={untilt}
              className="relative flex min-h-[clamp(400px,31vw,460px)] flex-col overflow-hidden rounded-[22px] p-5 text-white shadow-[0_24px_40px_-24px_rgba(20,10,40,.45)] transition-[transform,opacity,translate] duration-150 [transform-style:preserve-3d] max-[819px]:w-[74vw] max-[819px]:max-w-[320px] max-[819px]:shrink-0 max-[819px]:snap-center"
              style={{
                background: `radial-gradient(120% 80% at 50% 40%, ${c.accent}33, transparent 60%), ${c.flood}`,
                opacity: gridIn ? 1 : 0,
                translate: gridIn ? "0 0" : "0 28px",
                transition: `transform .15s, opacity .8s ${i * 80}ms, translate .8s cubic-bezier(.22,.8,.24,1) ${i * 80}ms`,
              }}
            >
              <div className="flex items-center justify-between font-mono text-[11px] tracking-[0.14em] uppercase opacity-80">
                <span>{c.label}</span>
                <span>{m.kind === "feed" ? "Pyth feed" : "Creator"}</span>
              </div>
              <h3 className="mt-3 font-display text-[clamp(20px,1.7vw,25px)] leading-[1.08] font-semibold tracking-[-0.02em]">{m.question}</h3>

              {/* coin slot: the 3D coin lands here on the live card */}
              <button
                aria-label={`Poke the ${c.label} coin`}
                onClick={isLive ? poke : undefined}
                className="relative mx-auto my-auto grid aspect-square w-[58%] cursor-pointer place-items-center [transform:translateZ(30px)]"
              >
                <span data-coin-anchor={`card-${c.id}`} className="absolute inset-0" />
                <span className="transition-opacity duration-300" style={{ opacity: isLive ? 0 : 1 }}>
                  <Chip size="min(26vw, 150px)" tilt={0} color={c.accent} deep={c.deep} label="YES" />
                </span>
              </button>

              <div className="[transform:translateZ(40px)]">
                <div className="flex h-2 overflow-hidden rounded-full bg-white/15">
                  <span className="bg-[#4ade80]" style={{ width: `${m.yes / 10_000}%` }} />
                  <span className="bg-[#fb7185]" style={{ width: `${100 - m.yes / 10_000}%` }} />
                </div>
                <div className="mt-3 flex items-center gap-2">
                  <Link href="/onboarding" className="num flex-1 rounded-full bg-white/95 py-2 text-center text-[13px] font-bold text-ink transition-transform hover:scale-[1.03]">
                    YES {cents(m.yes)}
                  </Link>
                  <Link href="/onboarding" className="num flex-1 rounded-full border border-white/60 py-2 text-center text-[13px] font-bold text-white transition-transform hover:scale-[1.03]">
                    NO {cents(1_000_000 - m.yes)}
                  </Link>
                </div>
                <div className="num mt-3 flex justify-between text-[11px] text-white/70">
                  <span>{usd(m.volume)} vol</span>
                  <span>{left(m.expiresInHours)}</span>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      <div className="mt-8 flex justify-center">
        <a
          href="#parlays"
          onClick={(e) => {
            const el = document.querySelector("#parlays") as HTMLElement | null;
            if (!el) return;
            e.preventDefault();
            if (lenis) lenis.scrollTo(el, { duration: 1.4 });
            else el.scrollIntoView({ behavior: "smooth" });
          }}
          className="inline-flex h-12 items-center gap-2 rounded-full bg-ink px-6 text-[15px] font-semibold text-white transition-transform hover:scale-[1.03]"
        >
          Stack them into a parlay
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden>
            <path d="M8 3v10M4 9l4 4 4-4" />
          </svg>
        </a>
      </div>
    </section>
  );
}
