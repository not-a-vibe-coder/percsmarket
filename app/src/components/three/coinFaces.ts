/**
 * Canvas-drawn coin faces. Front = YES, back = NO. Each face is a casino-chip
 * style token: a deep radial body, a striped outer ring, a fine inner ring and
 * the side, market and price in the brand fonts.
 */
export interface CoinFaceSpec {
  side: "YES" | "NO";
  title: string;
  /** Price text, e.g. "62¢". */
  price: string;
  flood: string;
  deep: string;
  accent: string;
}

function fontFamily(varName: string, fallback: string) {
  if (typeof document === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
  return v || fallback;
}

export async function ensureCoinFonts() {
  if (typeof document === "undefined") return;
  const display = fontFamily("--font-bricolage", "Bricolage Grotesque");
  const mono = fontFamily("--font-jetbrains-mono", "JetBrains Mono");
  await Promise.allSettled([
    document.fonts.load(`700 100px ${display}`),
    document.fonts.load(`500 100px ${mono}`),
  ]);
}

export function drawCoinFace(spec: CoinFaceSpec, size = 1024): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const r = size / 2;
  const display = fontFamily("--font-bricolage", "Bricolage Grotesque");
  const mono = fontFamily("--font-jetbrains-mono", "JetBrains Mono");
  const isYes = spec.side === "YES";

  g.translate(r, r);

  // body
  const body = g.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.05, 0, 0, r);
  body.addColorStop(0, mix(spec.flood, "#ffffff", 0.22));
  body.addColorStop(0.55, spec.flood);
  body.addColorStop(1, spec.deep);
  g.fillStyle = body;
  g.beginPath();
  g.arc(0, 0, r, 0, Math.PI * 2);
  g.fill();

  // chip stripes on the outer ring
  const ringOuter = r * 0.985;
  const ringInner = r * 0.8;
  const stripes = 12;
  for (let i = 0; i < stripes; i++) {
    const a0 = (i / stripes) * Math.PI * 2 - Math.PI / 2;
    const a1 = a0 + (Math.PI * 2) / stripes / 2.2;
    g.beginPath();
    g.arc(0, 0, ringOuter, a0, a1);
    g.arc(0, 0, ringInner, a1, a0, true);
    g.closePath();
    g.fillStyle = i % 2 ? "rgba(255,255,255,.88)" : mix(spec.accent, "#ffffff", 0.35);
    g.fill();
  }

  // inner fine rings
  g.lineWidth = size * 0.006;
  g.strokeStyle = "rgba(255,255,255,.55)";
  g.beginPath();
  g.arc(0, 0, ringInner * 0.965, 0, Math.PI * 2);
  g.stroke();
  g.setLineDash([size * 0.006, size * 0.014]);
  g.strokeStyle = "rgba(255,255,255,.35)";
  g.beginPath();
  g.arc(0, 0, ringInner * 0.9, 0, Math.PI * 2);
  g.stroke();
  g.setLineDash([]);

  // inner disc sheen
  const sheen = g.createLinearGradient(-r, -r, r, r);
  sheen.addColorStop(0, "rgba(255,255,255,.18)");
  sheen.addColorStop(0.45, "rgba(255,255,255,0)");
  sheen.addColorStop(1, "rgba(0,0,0,.22)");
  g.fillStyle = sheen;
  g.beginPath();
  g.arc(0, 0, ringInner * 0.93, 0, Math.PI * 2);
  g.fill();

  g.textAlign = "center";
  g.textBaseline = "alphabetic";
  g.fillStyle = "#ffffff";

  // brand line
  g.font = `600 ${size * 0.045}px ${mono}`;
  g.globalAlpha = 0.85;
  g.fillText("PERCSMARKET", 0, -r * 0.43);
  g.globalAlpha = 1;

  // side
  g.font = `700 ${size * (isYes ? 0.27 : 0.3)}px ${display}`;
  g.shadowColor = "rgba(0,0,0,.25)";
  g.shadowBlur = size * 0.02;
  g.shadowOffsetY = size * 0.008;
  g.fillText(spec.side, 0, r * 0.13);
  g.shadowColor = "transparent";

  // market + price pill
  g.font = `500 ${size * 0.046}px ${mono}`;
  g.globalAlpha = 0.92;
  g.fillText(spec.title.toUpperCase(), 0, r * 0.33);
  g.globalAlpha = 1;

  const pillW = size * 0.24, pillH = size * 0.085;
  roundRect(g, -pillW / 2, r * 0.42, pillW, pillH, pillH / 2);
  g.fillStyle = isYes ? "#4ade80" : "#fb7185";
  g.fill();
  g.fillStyle = "#07060b";
  g.font = `700 ${size * 0.052}px ${mono}`;
  g.fillText(spec.price, 0, r * 0.42 + pillH * 0.7);

  return c;
}

/** Reeded edge: fine vertical stripes, tiled around the circumference. */
export function drawCoinEdge(spec: Pick<CoinFaceSpec, "flood" | "deep" | "accent">): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 32;
  const g = c.getContext("2d")!;
  g.fillStyle = spec.deep;
  g.fillRect(0, 0, c.width, c.height);
  for (let x = 0; x < c.width; x += 8) {
    g.fillStyle = mix(spec.flood, "#ffffff", 0.25);
    g.fillRect(x, 0, 4, c.height);
  }
  // chip edge inlays
  for (let i = 0; i < 6; i++) {
    g.fillStyle = "rgba(255,255,255,.85)";
    g.fillRect((i / 6) * c.width, 0, 26, c.height);
  }
  return c;
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

export function mix(a: string, b: string, t: number) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const ch = (p: number, s: number) => (p >> s) & 255;
  const m = (s: number) => Math.round(ch(pa, s) + (ch(pb, s) - ch(pa, s)) * t);
  return `rgb(${m(16)},${m(8)},${m(0)})`;
}
