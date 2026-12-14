/**
 * Screen-space coupon dust, built on the coupon-dust checkout model
 * (src/components/ui/coupon-dust-checkout.tsx): a ticket dissolves behind a
 * ragged edge, its dust flies along a bezier, and the target rebuilds left to
 * right as the dust lands. One fixed canvas overlay is shared by every effect,
 * so dust can cross the page (market card → bet slip, side ticket → order total).
 * Decorative only: callers never wait on it for state, and reduced motion skips it.
 */
import { bezier, clamp01, easeInOutCubic, mulberry32, sampleStops, T, type CouponStop } from "@/components/ui/coupon-dust-checkout";
import { prefersReducedMotion } from "./useReducedMotion";

export type { CouponStop };

/** Ticket tints: YES mint, NO rose, parlays iridescent (the checkout's HOLO). */
export const STOPS = {
  yes: [
    [0, "#dcfce7"],
    [0.3, "#a7f3d0"],
    [0.55, "#c7f9e5"],
    [0.8, "#e9fbd1"],
    [1, "#bbf7d0"],
  ] as CouponStop[],
  no: [
    [0, "#ffe4ea"],
    [0.3, "#fecdd8"],
    [0.55, "#fbd0ec"],
    [0.8, "#ffe1d4"],
    [1, "#fecaca"],
  ] as CouponStop[],
  parlay: [
    [0, "#f6c9ec"],
    [0.22, "#cddcff"],
    [0.42, "#b8f0e1"],
    [0.6, "#eef3c4"],
    [0.8, "#dcc6ff"],
    [1, "#f9d6ef"],
  ] as CouponStop[],
};
export type TicketKind = keyof typeof STOPS;

/** The ticket face: a soft highlight over a 115° gradient of the stops (same recipe as the checkout). */
export function ticketBg(stops: CouponStop[]) {
  const s = stops.map(([p, c]) => `${c} ${Math.round(p * 100)}%`).join(",");
  return `radial-gradient(120% 90% at 28% 18%,rgba(255,255,255,.6),rgba(255,255,255,0) 58%),linear-gradient(115deg,${s})`;
}

/** The ragged dissolve edge for a ticket `w` px wide, at height v (0..1), progress p, time t. */
export function edgeAt(v: number, p: number, t: number, w: number) {
  return p * (w + 30) - 15 + 7 * Math.sin(v * 8.5 + t * 17) + 4 * Math.sin(v * 21 - t * 11);
}

/** Clip-path polygon that hides everything left of the ragged edge. */
export function raggedClip(p: number, t: number, w: number, h: number) {
  const pts: string[] = [];
  for (let k = 0; k <= 12; k++) {
    const v = k / 12;
    pts.push(`${edgeAt(v, p, t, w).toFixed(1)}px ${(v * h).toFixed(1)}px`);
  }
  pts.push(`${w + 2}px ${h}px`, `${w + 2}px 0px`);
  return `polygon(${pts.join(",")})`;
}

/** Particle color: the stop color at x, lifted toward white by w. */
function dustColor(stops: CouponStop[], x: number, w: number) {
  const c = sampleStops(stops, x).map((v) => Math.round(v + (255 - v) * w));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

// ── shared overlay ──────────────────────────────────────────────────────────

type System = (now: number, ctx: CanvasRenderingContext2D) => boolean;
const systems = new Set<System>();
let canvas: HTMLCanvasElement | null = null;
let raf = 0;
let dpr = 1;

function ensureCanvas() {
  if (canvas && document.body.contains(canvas)) return canvas;
  canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  Object.assign(canvas.style, { position: "fixed", inset: "0", width: "100vw", height: "100vh", pointerEvents: "none", zIndex: "80" });
  document.body.appendChild(canvas);
  const fit = () => {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas!.width = Math.round(window.innerWidth * dpr);
    canvas!.height = Math.round(window.innerHeight * dpr);
  };
  fit();
  window.addEventListener("resize", fit);
  return canvas;
}

function loop(now: number) {
  const c = ensureCanvas();
  const ctx = c.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  ctx.globalCompositeOperation = "lighter";
  for (const s of systems) if (!s(now, ctx)) systems.delete(s);
  ctx.globalAlpha = 1;
  if (systems.size) raf = requestAnimationFrame(loop);
  else {
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    raf = 0;
  }
}

function start(s: System) {
  ensureCanvas();
  systems.add(s);
  if (!raf) raf = requestAnimationFrame(loop);
}

const rectOf = (x: HTMLElement | DOMRect) => (x instanceof HTMLElement ? x.getBoundingClientRect() : x);

// ── effects ────────────────────────────────────────────────────────────────

export interface FlyOptions {
  /** Where the dust comes from: an element (measured now) or a rect captured at click time. */
  from: HTMLElement | DOMRect;
  /** The element that rebuilds as the dust lands; re-measured every frame so it can move. */
  to: HTMLElement;
  stops: CouponStop[];
  /** Wipe this element behind the ragged edge as its dust lifts off (restored afterwards). */
  dissolve?: HTMLElement | null;
  /** Leave the dissolved element hidden afterwards (the caller restores its clip-path). */
  keepDissolved?: boolean;
  seed?: number;
}

/**
 * Source → dust → target, on the checkout's timeline: wipe, drift, bezier flight
 * (up and over, then down into the slot), and the target revealed left to right.
 * Resolves when the target is whole again.
 */
export function flyDust({ from, to, stops, dissolve, keepDissolved = false, seed = 7 }: FlyOptions): Promise<void> {
  if (typeof window === "undefined" || prefersReducedMotion()) return Promise.resolve();
  const s0 = rectOf(from);
  if (s0.width < 2 || s0.height < 2) return Promise.resolve();
  return new Promise((resolve) => {
    const rnd = mulberry32(seed);
    const W = s0.width;
    const H = s0.height;
    const n = Math.max(160, Math.min(900, Math.round((W * H) / 4.4)));
    const u = new Float32Array(n), v = new Float32Array(n), rel = new Float32Array(n).fill(-1), dep = new Float32Array(n), dur = new Float32Array(n);
    const vx = new Float32Array(n), vy = new Float32Array(n), j1x = new Float32Array(n), j1y = new Float32Array(n), j2x = new Float32Array(n), j2y = new Float32Array(n);
    const lat = new Float32Array(n), size = new Float32Array(n), tw = new Float32Array(n);
    const col: string[] = [];
    for (let k = 0; k < n; k++) {
      u[k] = rnd();
      v[k] = rnd();
      dep[k] = T.depart + u[k]! * T.departSpread + rnd() * 0.04;
      dur[k] = T.travel * (0.95 + rnd() * 0.1);
      vx[k] = -22 + rnd() * 42;
      vy[k] = (v[k]! - 0.5) * 44 + (rnd() - 0.6) * 28;
      j1x[k] = (rnd() - 0.5) * 36;
      j1y[k] = (rnd() - 0.5) * 36;
      j2x[k] = (rnd() - 0.5) * 40;
      j2y[k] = (rnd() - 0.5) * 30;
      lat[k] = (rnd() - 0.5) * 2;
      const spark = rnd() < 0.07;
      size[k] = spark ? 2 : 1 + rnd() * 0.7;
      tw[k] = rnd() * 6.283;
      col.push(dustColor(stops, u[k]! * 0.75 + v[k]! * 0.25, spark ? 0.85 : 0.3 + rnd() * 0.55));
    }

    to.style.clipPath = "inset(0 100% 0 0)";
    to.style.filter = "blur(2.5px)";
    const t0 = performance.now();
    const finish = () => {
      to.style.clipPath = "";
      to.style.filter = "";
      if (dissolve && !keepDissolved) dissolve.style.clipPath = "";
      resolve();
    };

    start((now, ctx) => {
      if (!to.isConnected) {
        if (dissolve) dissolve.style.clipPath = "";
        resolve();
        return false;
      }
      const t = (now - t0) / 1000;
      const tr = to.getBoundingClientRect();
      const scx = s0.left + W / 2, scy = s0.top + H / 2;
      const tcx = tr.left + tr.width / 2, tcy = tr.top + tr.height / 2;
      const dx = tcx - scx;
      // up and over toward the target, then down into its slot
      const p1x = scx + dx * 0.35, p1y = Math.min(scy, tcy) - 70 - Math.min(120, Math.abs(dx) * 0.08);
      const p2x = scx + dx * 0.85, p2y = tcy - 60;

      const p = clamp01((t - T.wipeAt) / T.wipe);
      if (dissolve && t >= T.wipeAt) dissolve.style.clipPath = p >= 1 ? "inset(0 0 0 100%)" : raggedClip(p, t, W, H);

      let landed = 0;
      for (let k = 0; k < n; k++) {
        if (rel[k]! < 0) {
          if (t >= T.wipeAt && edgeAt(v[k]!, p, t, W) >= u[k]! * W) {
            rel[k] = t;
            if (dep[k]! < t + 0.12) dep[k] = t + 0.12;
          } else continue;
        }
        const arr = dep[k]! + dur[k]!;
        const ex = tr.left + u[k]! * tr.width, ey = tr.top + v[k]! * tr.height;
        let x: number, y: number, a = 1;
        if (t < arr) {
          const dt = Math.min(t, dep[k]!) - rel[k]!;
          const g = (1 - Math.exp(-dt * 2.6)) / 2.6;
          const wob = Math.sin(t * 5 + tw[k]!) * 1.2;
          const bx = s0.left + u[k]! * W + vx[k]! * g + wob;
          const by = s0.top + v[k]! * H + vy[k]! * g + wob * 0.6;
          if (t < dep[k]!) {
            x = bx;
            y = by;
            a = Math.min(1, (t - rel[k]!) * 14);
          } else {
            const s = easeInOutCubic((t - dep[k]!) / dur[k]!);
            const c1x = p1x + j1x[k]!, c1y = p1y + j1y[k]!, c2x = p2x + j2x[k]!, c2y = p2y + j2y[k]!;
            x = bezier(bx, c1x, c2x, ex, s);
            y = bezier(by, c1y, c2y, ey, s);
            const ddx = bezier(bx, c1x, c2x, ex, Math.min(1, s + 0.01)) - x;
            const ddy = bezier(by, c1y, c2y, ey, Math.min(1, s + 0.01)) - y;
            const ln = Math.hypot(ddx, ddy) || 1;
            const off = lat[k]! * Math.sin(Math.PI * s) * 11;
            x += (-ddy / ln) * off;
            y += (ddx / ln) * off;
          }
        } else {
          landed++;
          a = 1 - (t - arr) / 0.14;
          if (a <= 0) continue;
          x = ex;
          y = ey;
        }
        ctx.globalAlpha = a * (0.62 + 0.38 * Math.sin(t * 19 + tw[k]! * 3));
        ctx.fillStyle = col[k]!;
        ctx.fillRect(x - size[k]! / 2, y - size[k]! / 2, size[k]!, size[k]!);
      }

      const q = landed / n;
      to.style.clipPath = q >= 1 ? "" : `inset(0 ${((1 - q) * 100).toFixed(1)}% 0 0)`;
      const b = 2.5 * (1 - clamp01((t - 1.37) / 0.2));
      to.style.filter = b > 0.02 && q < 1 ? `blur(${b.toFixed(2)}px)` : "";
      if (t < T.end || landed < n) return true;
      finish();
      return false;
    });
  });
}

/** The order-placed ring: iridescent dust thrown out from a point (the badge's centre). */
export function burstDust(at: HTMLElement | { x: number; y: number }, stops: CouponStop[], seed = 31) {
  if (typeof window === "undefined" || prefersReducedMotion()) return;
  const r = at instanceof HTMLElement ? at.getBoundingClientRect() : null;
  const cx = r ? r.left + r.width / 2 : (at as { x: number }).x;
  const cy = r ? r.top + r.height / 2 : (at as { y: number }).y;
  const rnd = mulberry32(seed);
  const n = 220;
  const ps = Array.from({ length: n }, () => {
    const big = rnd() < 0.08;
    return { a: rnd() * Math.PI * 2, s: 70 + rnd() * 170, life: 0.55 + rnd() * 0.6, sz: big ? 2 : 1 + rnd() * 0.7, c: dustColor(stops, rnd(), 0.3 + rnd() * 0.6) };
  });
  const t0 = performance.now();
  start((now, ctx) => {
    const t = (now - t0) / 1000;
    let alive = 0;
    ps.forEach((p, k) => {
      const a = 1 - t / p.life;
      if (a <= 0) return;
      alive++;
      const d = 30 + (p.s * (1 - Math.exp(-t * 3.2))) / 3.2;
      ctx.globalAlpha = a * (0.6 + 0.4 * Math.sin(t * 21 + k));
      ctx.fillStyle = p.c;
      ctx.fillRect(cx + Math.cos(p.a) * d - p.sz / 2, cy + Math.sin(p.a) * d + 18 * t * t - p.sz / 2, p.sz, p.sz);
    });
    return alive > 0;
  });
}

/** A ticket leaving: wiped behind the ragged edge while its dust drifts up and fades. */
export function dissolveOut(el: HTMLElement, stops: CouponStop[], seed = 13): Promise<void> {
  if (typeof window === "undefined" || prefersReducedMotion()) return Promise.resolve();
  const r = el.getBoundingClientRect();
  const rnd = mulberry32(seed);
  const n = Math.max(120, Math.min(600, Math.round((r.width * r.height) / 6)));
  const ps = Array.from({ length: n }, () => ({ u: rnd(), v: rnd(), rel: -1, vx: -10 + rnd() * 50, vy: -20 - rnd() * 50, life: 0.45 + rnd() * 0.4, sz: rnd() < 0.07 ? 2 : 1 + rnd() * 0.7, c: "" }));
  ps.forEach((p) => (p.c = dustColor(stops, p.u, 0.35 + rnd() * 0.5)));
  const t0 = performance.now();
  const WIPE = 0.38;
  return new Promise((resolve) => {
    start((now, ctx) => {
      const t = (now - t0) / 1000;
      const p = clamp01(t / WIPE);
      if (el.isConnected) el.style.clipPath = p >= 1 ? "inset(0 0 0 100%)" : raggedClip(p, t, r.width, r.height);
      let alive = 0;
      for (const d of ps) {
        if (d.rel < 0) {
          if (edgeAt(d.v, p, t, r.width) >= d.u * r.width) d.rel = t;
          else {
            alive++;
            continue;
          }
        }
        const dt = t - d.rel;
        const a = 1 - dt / d.life;
        if (a <= 0) continue;
        alive++;
        ctx.globalAlpha = a;
        ctx.fillStyle = d.c;
        ctx.fillRect(r.left + d.u * r.width + d.vx * dt, r.top + d.v * r.height + d.vy * dt, d.sz, d.sz);
      }
      if (alive && t < WIPE + 1.2) return true;
      resolve();
      return false;
    });
  });
}
