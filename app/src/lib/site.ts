/**
 * Canonical site facts for metadata, sitemap, robots and structured data.
 * Set NEXT_PUBLIC_SITE_URL in the deploy env when the custom domain goes live;
 * until then everything points at the Vercel domain.
 */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://percsmarket.vercel.app").replace(/\/+$/, "");

export const SITE_NAME = "Percsmarket";

export const SITE_TITLE = "Percsmarket: leveraged prediction markets on Solana";

export const SITE_DESCRIPTION =
  "Launch prediction markets on Solana, trade them with leverage that decays to 1x before resolution, pledge YES/NO positions as collateral and stack parlays you can cash out live.";
