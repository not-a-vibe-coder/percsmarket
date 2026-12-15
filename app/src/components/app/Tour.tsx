"use client";

/**
 * Guided tour host: starts each page's tour on first visit, or when "Take the tour" asks.
 * A spotlight cutout (a rounded hole in a dimmed page) follows the step's data-tour target,
 * and a glass card beside it shows "step x of y" with Back / Next / Skip. Esc skips, arrow
 * keys step, focus stays in the card. Steps whose target isn't visible are skipped.
 */
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { TOURS, markTourDone, nextVisible, tourDone, tourForPath, type TourId, type TourStep } from "@/lib/tour";

const PAD = 8;
const GAP = 14;

function isShown(el: Element): boolean {
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2 || el.closest("[inert]")) return false;
  const check = (el as Element & { checkVisibility?: (o?: object) => boolean }).checkVisibility;
  return check ? check.call(el, { visibilityProperty: true, checkVisibilityCSS: true }) : true;
}

function findTarget(s: TourStep): HTMLElement | null {
  for (const k of s.targets) for (const el of document.querySelectorAll<HTMLElement>(`[data-tour="${k}"]`)) if (isShown(el)) return el;
  return null;
}

const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function TourHost() {
  const path = usePathname();
  const router = useRouter();
  const [run, setRun] = useState<{ id: TourId; i: number } | null>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const pending = useRef<TourId | null>(null);

  const begin = useCallback((id: TourId, force: boolean) => {
    if (!force && tourDone(id)) return () => {};
    let tries = 0;
    let t: ReturnType<typeof setTimeout>;
    // wait for the page's data to render, then start with whatever targets are on screen
    const poll = () => {
      const steps = TOURS[id];
      const seen = steps.filter((s) => findTarget(s)).length;
      if (seen >= Math.ceil(steps.length / 2) || (tries > 12 && seen > 0)) {
        const first = nextVisible(steps, -1, 1, (s) => !!findTarget(s));
        window.dispatchEvent(new Event("pm:close-menu"));
        if (first >= 0) setRun({ id, i: first });
        return;
      }
      if (++tries <= 20) t = setTimeout(poll, 400);
    };
    t = setTimeout(poll, force ? 350 : 1200);
    return () => clearTimeout(t);
  }, []);

  // first visit to a toured page; or the replay queued by "Take the tour" before navigating
  useEffect(() => {
    setRun(null);
    const id = tourForPath(path);
    if (!id) return;
    const force = pending.current === id;
    pending.current = null;
    return begin(id, force);
  }, [path, begin]);

  useEffect(() => {
    const onStart = () => {
      const id = tourForPath(path);
      if (id) return void begin(id, true);
      pending.current = "app";
      router.push("/markets");
    };
    window.addEventListener("pm:start-tour", onStart);
    return () => window.removeEventListener("pm:start-tour", onStart);
  }, [path, begin, router]);

  const steps = run ? TOURS[run.id] : [];
  const step = run ? steps[run.i] : undefined;

  const end = useCallback(() => {
    if (run) markTourDone(run.id);
    setRun(null);
    setRect(null);
  }, [run]);

  const go = useCallback(
    (dir: 1 | -1) => {
      if (!run) return;
      const n = nextVisible(steps, run.i, dir, (s) => !!findTarget(s));
      if (n >= 0) setRun({ ...run, i: n });
      else if (dir === 1) end();
    },
    [run, steps, end],
  );

  // bring the target into view, then keep the spotlight on it through scroll and resize
  useLayoutEffect(() => {
    if (!step) return;
    const el = findTarget(step);
    if (!el) return void go(1);
    const r = el.getBoundingClientRect();
    const vh = window.innerHeight;
    const tall = r.height > vh * 0.55;
    const top = window.scrollY + r.top - (tall ? 88 : Math.max(88, (vh - r.height) / 2 - 60));
    window.scrollTo({ top: Math.max(0, top), behavior: reduced() ? "auto" : "smooth" });
    let raf = 0;
    const measure = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setRect(el.getBoundingClientRect()));
    };
    measure();
    window.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
      ro.disconnect();
    };
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!run || !step) return null;
  return createPortal(<TourCard steps={steps} index={run.i} step={step} rect={rect} onNext={() => go(1)} onBack={() => go(-1)} onSkip={end} />, document.body);
}

function TourCard({ steps, index, step, rect, onNext, onBack, onSkip }: { steps: TourStep[]; index: number; step: TourStep; rect: DOMRect | null; onNext: () => void; onBack: () => void; onSkip: () => void }) {
  const card = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const [size, setSize] = useState({ w: 340, h: 200 });
  const [vp, setVp] = useState({ w: 1024, h: 768 });

  // "step x of y" counts the steps that are on screen right now
  const live = steps.map((s, i) => (i === index || findTarget(s) ? i : -1)).filter((i) => i >= 0);
  const pos = live.indexOf(index) + 1;
  const last = nextVisible(steps, index, 1, (s) => !!findTarget(s)) < 0;
  const first = nextVisible(steps, index, -1, (s) => !!findTarget(s)) < 0;

  useLayoutEffect(() => {
    setVp({ w: window.innerWidth, h: window.innerHeight });
    if (card.current) setSize({ w: card.current.offsetWidth, h: card.current.offsetHeight });
  }, [index, rect]);

  useEffect(() => {
    next.current?.focus({ preventScroll: true });
  }, [index]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return onSkip();
      if (e.key === "ArrowRight") return onNext();
      if (e.key === "ArrowLeft" && !first) return onBack();
      if (e.key === "Tab" && card.current) {
        const els = [...card.current.querySelectorAll<HTMLElement>("button")];
        const a = els[0]!;
        const z = els[els.length - 1]!;
        if (e.shiftKey && (document.activeElement === a || !card.current.contains(document.activeElement))) (e.preventDefault(), z.focus());
        else if (!e.shiftKey && (document.activeElement === z || !card.current.contains(document.activeElement))) (e.preventDefault(), a.focus());
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onNext, onBack, onSkip, first]);

  // the hole, clamped to the viewport so a tall target still reads as spotlit
  const hole = rect && {
    left: Math.max(4, rect.left - PAD),
    top: Math.max(4, rect.top - PAD),
    right: Math.min(vp.w - 4, rect.right + PAD),
    bottom: Math.min(vp.h - 4, rect.bottom + PAD),
  };
  let style: React.CSSProperties = { left: 12, right: 12, bottom: 12 };
  if (hole && vp.w >= 640) {
    const w = Math.min(360, vp.w - 24);
    const left = Math.min(Math.max(12, (hole.left + hole.right) / 2 - w / 2), vp.w - w - 12);
    if (vp.h - hole.bottom > size.h + GAP + 12) style = { left, top: hole.bottom + GAP, width: w };
    else if (hole.top > size.h + GAP + 12) style = { left, top: hole.top - GAP - size.h, width: w };
    else style = { left, bottom: 12, width: w };
  } else if (hole && hole.bottom > vp.h - size.h - 24 && hole.top > size.h + 24) {
    // phones: card at the bottom unless that would cover the target, then at the top
    style = { left: 12, right: 12, top: 12 };
  }

  return (
    <div className="pm-tour fixed inset-0 z-[95]">
      <div className="absolute inset-0" aria-hidden />
      {hole ? (
        <div
          className="pm-tour-hole pointer-events-none absolute rounded-[18px] ring-1 ring-white/35"
          style={{ left: hole.left, top: hole.top, width: hole.right - hole.left, height: hole.bottom - hole.top, boxShadow: "0 0 0 9999px rgba(7,6,11,.66)" }}
          aria-hidden
        />
      ) : (
        <div className="absolute inset-0 bg-[rgba(7,6,11,.66)]" aria-hidden />
      )}
      <div
        ref={card}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pm-tour-title"
        aria-describedby="pm-tour-body"
        className="pm-tour-card glass glass-strong absolute rounded-[22px] p-5 text-white shadow-[0_24px_60px_-20px_rgba(0,0,0,.8)]"
        style={style}
      >
        <div className="flex items-center justify-between gap-3">
          <span className="num text-[11px] tracking-[.08em] text-white/50 uppercase" aria-live="polite">
            Step {pos} of {live.length}
          </span>
          <button type="button" onClick={onSkip} className="cursor-pointer rounded-full px-2 py-1 text-[12px] text-white/55 hover:text-white">
            Skip tour
          </button>
        </div>
        <h2 id="pm-tour-title" className="mt-2 font-display text-[19px] font-semibold tracking-tight">
          {step.title}
        </h2>
        <p id="pm-tour-body" className="mt-1.5 text-[14px] leading-relaxed text-white/70">
          {step.body}
        </p>
        <div className="mt-4 flex items-center justify-between gap-2">
          <div className="flex gap-1" aria-hidden>
            {live.map((i) => (
              <span key={i} className={`h-1.5 rounded-full transition-all ${i === index ? "w-4 bg-white" : "w-1.5 bg-white/25"}`} />
            ))}
          </div>
          <div className="flex gap-2">
            {!first && (
              <button type="button" onClick={onBack} className="pm-fill pm-fill-light h-9 cursor-pointer rounded-full border border-white/15 px-4 text-[13px] font-semibold">
                Back
              </button>
            )}
            <button ref={next} type="button" onClick={onNext} className="pm-fill h-9 cursor-pointer rounded-full bg-white px-4 text-[13px] font-semibold text-ink">
              {last ? "Done" : "Next"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
