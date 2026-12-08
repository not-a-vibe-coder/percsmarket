import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

/** Home-screen icon: the pill mark on ink, matching public/icon.svg. */
export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#07060b" }}>
        <svg width="150" height="150" viewBox="0 0 32 32">
          <g transform="rotate(-40 16 16)">
            <path d="M15.2 9.5H10a6.5 6.5 0 0 0 0 13h5.2z" fill="#ec4899" />
            <path d="M16.8 9.5H22a6.5 6.5 0 0 1 0 13h-5.2z" fill="#f4f1fa" />
          </g>
        </svg>
      </div>
    ),
    size,
  );
}
