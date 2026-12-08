/**
 * Market question metadata. A market stores only `question_uri` on chain
 * (≤ 128 bytes); the question itself is content-addressed:
 *
 *   uri = "percs:q:" + sha256(canonical JSON)   (72 bytes)
 *
 * The frontend computes the URI locally, uploads the body to the indexer
 * (`POST /api/questions`), then calls `create_market` with the URI. Anyone can
 * re-hash the body to check it matches what's on chain.
 */

export const QUESTION_URI_PREFIX = "percs:q:";
export const QUESTION_CATEGORIES = ["crypto", "politics", "sports", "culture"] as const;
export type QuestionCategory = (typeof QUESTION_CATEGORIES)[number];

export const QUESTION_LIMITS = { title: 140, description: 2_000, resolutionSource: 280, imageUrl: 512 } as const;

export interface QuestionMeta {
  /** The YES/NO question, e.g. "Will SOL close above $300 on Dec 31?" */
  title: string;
  category: QuestionCategory;
  /** How the outcome is decided; shown on the market page. */
  description?: string;
  /** Link or name of the source the creator will resolve from. */
  resolutionSource?: string;
  imageUrl?: string;
}

/** Field errors for a question body; empty when it's valid. */
export function validateQuestion(q: unknown): string[] {
  const errors: string[] = [];
  if (!q || typeof q !== "object" || Array.isArray(q)) return ["question must be an object"];
  const o = q as Record<string, unknown>;
  const known = new Set(["title", "category", "description", "resolutionSource", "imageUrl"]);
  for (const k of Object.keys(o)) if (!known.has(k)) errors.push(`unknown field: ${k}`);
  const str = (k: keyof typeof QUESTION_LIMITS, required: boolean) => {
    const v = o[k];
    if (v === undefined) {
      if (required) errors.push(`${k} is required`);
      return;
    }
    if (typeof v !== "string") return void errors.push(`${k} must be a string`);
    if (required && v.trim().length === 0) errors.push(`${k} is required`);
    if (v.trim().length > QUESTION_LIMITS[k]) errors.push(`${k} is longer than ${QUESTION_LIMITS[k]} characters`);
  };
  str("title", true);
  str("description", false);
  str("resolutionSource", false);
  str("imageUrl", false);
  if (typeof o.imageUrl === "string" && o.imageUrl.trim() && !/^https:\/\//.test(o.imageUrl.trim())) errors.push("imageUrl must be https");
  if (!QUESTION_CATEGORIES.includes(o.category as QuestionCategory)) errors.push(`category must be one of ${QUESTION_CATEGORIES.join(", ")}`);
  return errors;
}

/** Trimmed, empty fields dropped, keys sorted: the exact bytes that are hashed. */
export function canonicalQuestion(q: QuestionMeta): string {
  const errors = validateQuestion(q);
  if (errors.length) throw new Error(`invalid question: ${errors.join("; ")}`);
  const out: Record<string, string> = {};
  for (const k of Object.keys(q).sort()) {
    const v = (q as unknown as Record<string, string | undefined>)[k]?.trim();
    if (v) out[k] = v;
  }
  return JSON.stringify(out);
}

/** sha256 of the canonical JSON, lowercase hex. */
export async function questionHash(q: QuestionMeta): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonicalQuestion(q)));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export const questionUri = (hash: string) => `${QUESTION_URI_PREFIX}${hash}`;

/** The hash inside a `percs:q:` URI, or null for any other URI. */
export function parseQuestionUri(uri: string): string | null {
  if (!uri.startsWith(QUESTION_URI_PREFIX)) return null;
  const h = uri.slice(QUESTION_URI_PREFIX.length);
  return /^[0-9a-f]{64}$/.test(h) ? h : null;
}
