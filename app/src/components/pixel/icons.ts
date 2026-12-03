/**
 * 9×9 pixel icons. Each is one concept from the product:
 * coin (a YES/NO token), ticket (a parlay leg), hourglass (leverage decay),
 * bolt (leverage), chart (a live mark), check (YES) and cross (NO).
 *
 * Palette keys: k outline, w highlight, a amber, p pink, c cyan, v violet,
 * g yes-green, r no-rose. `.` is empty.
 */
export const PIXEL_PALETTE: Record<string, string> = {
  k: "#f4f1fa",
  w: "#ffffff",
  a: "#f59e0b",
  p: "#ec4899",
  c: "#22d3ee",
  v: "#8b5cf6",
  g: "#4ade80",
  r: "#fb7185",
};

export const PIXEL_ICONS = {
  coin: [
    "..kkkkk..",
    ".kaaaaak.",
    "kaawaaaak",
    "kawaaaaak",
    "kakkkkkak",
    "kaaaaaaak",
    "kaaaaaaak",
    ".kaaaaak.",
    "..kkkkk..",
  ],
  ticket: [
    ".........",
    "kkkkkkkkk",
    "kpppkpppk",
    ".pwpkppp.",
    "kpppkpppk",
    ".pppkppp.",
    "kpppkpppk",
    "kkkkkkkkk",
    ".........",
  ],
  hourglass: [
    "kkkkkkkkk",
    ".kcccccK.".replace("K", "k"),
    "..kcwck..",
    "...kck...",
    "....k....",
    "...k.k...",
    "..kcccK..".replace("K", "k"),
    ".kcccccK.".replace("K", "k"),
    "kkkkkkkkk",
  ],
  bolt: [
    ".....kk..",
    "....kak..",
    "...kak...",
    "..kawakk.",
    ".kkkaak..",
    "...kak...",
    "..kak....",
    "..kk.....",
    ".........",
  ],
  chart: [
    ".......gg",
    "......gwg",
    "k....gg..",
    "k...g....",
    "k.gg.....",
    "kg.......",
    "k........",
    "kkkkkkkkk",
    ".........",
  ],
  check: [
    ".........",
    ".......kk",
    "......kgk",
    ".kk..kgk.",
    ".kgkkgk..",
    "..kggk...",
    "...kk....",
    ".........",
    ".........",
  ],
  cross: [
    ".........",
    ".kk...kk.",
    ".krk.krk.",
    "..krkrk..",
    "...krk...",
    "..krkrk..",
    ".krk.krk.",
    ".kk...kk.",
    ".........",
  ],
} as const;

export type PixelIconName = keyof typeof PIXEL_ICONS;
export const PIXEL_ORDER: PixelIconName[] = ["coin", "ticket", "hourglass", "bolt", "chart", "check", "cross"];
