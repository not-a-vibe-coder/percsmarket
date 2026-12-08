import { ImageResponse } from "next/og";
import { SITE_DESCRIPTION } from "@/lib/site";

export const alt = "Percsmarket: leveraged prediction markets on Solana";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Share card: pill mark, wordmark, tagline and pitch on the ink background. */
export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "72px 80px",
          background:
            "radial-gradient(60% 70% at 10% 0%, rgba(139,92,246,.55), transparent 70%), radial-gradient(50% 60% at 95% 10%, rgba(236,72,153,.4), transparent 70%), #07060b",
          color: "#f4f1fa",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <svg width="72" height="72" viewBox="0 0 32 32">
            <g transform="rotate(-40 16 16)">
              <path d="M15.2 9.5H10a6.5 6.5 0 0 0 0 13h5.2z" fill="#ec4899" />
              <path d="M16.8 9.5H22a6.5 6.5 0 0 1 0 13h-5.2z" fill="#f4f1fa" />
            </g>
          </svg>
          <div style={{ display: "flex", fontSize: 44, fontWeight: 700, letterSpacing: "-0.04em" }}>
            percs<span style={{ opacity: 0.7, fontWeight: 500 }}>market</span>
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          <div style={{ fontSize: 96, fontWeight: 700, lineHeight: 1, letterSpacing: "-0.045em" }}>Every belief is capital.</div>
          <div style={{ fontSize: 30, lineHeight: 1.35, color: "rgba(244,241,250,.72)", maxWidth: 980 }}>{SITE_DESCRIPTION}</div>
        </div>
      </div>
    ),
    size,
  );
}
