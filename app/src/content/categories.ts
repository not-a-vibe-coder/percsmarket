/**
 * Market categories for the landing hero. Each one floods the screen with its
 * own colour; the palette is the aurora set from CLAUDE.md §5 pushed deeper so
 * white type stays legible on top.
 */
export interface Category {
  id: "crypto" | "politics" | "sports" | "culture";
  word: string;
  label: string;
  /** Full-screen flood. */
  flood: string;
  /** Lighter accent for chips, rings and glows. */
  accent: string;
  /** Deep shade for coin rims and shadows. */
  deep: string;
}

export const CATEGORIES: readonly Category[] = [
  { id: "crypto", word: "Crypto", label: "Crypto", flood: "#5b3fd6", accent: "#b9a4ff", deep: "#2a1a78" },
  { id: "politics", word: "Politics", label: "Politics", flood: "#c93a78", accent: "#ffb3d4", deep: "#5e1236" },
  { id: "sports", word: "Sports", label: "Sports", flood: "#118ea3", accent: "#9cf0ff", deep: "#073f4a" },
  { id: "culture", word: "Culture", label: "Culture", flood: "#d9821a", accent: "#ffd79a", deep: "#6a3806" },
] as const;
