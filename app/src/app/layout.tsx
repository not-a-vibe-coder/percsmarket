import type { Metadata, Viewport } from "next";
import "./globals.css";
import { jetbrainsMono, spaceGrotesk } from "./fonts";

export const metadata: Metadata = {
  title: "Percsmarket — Every belief is capital",
  description:
    "Launch prediction markets, trade them with leverage that decays to 1x before resolution, pledge positions as collateral and stack parlays you can cash out live. On Solana.",
  icons: { icon: "/icon.svg" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#07060b",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${spaceGrotesk.variable} ${jetbrainsMono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
