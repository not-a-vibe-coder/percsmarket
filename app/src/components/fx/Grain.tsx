/** Film grain + vignette, fixed over everything, never interactive. */
export function Grain({ opacity = 0.09 }: { opacity?: number }) {
  return (
    <>
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 z-[90] mix-blend-overlay"
        style={{
          opacity,
          backgroundImage:
            "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='220' height='220'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 1.4 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>\")",
        }}
      />
      <Vignette />
    </>
  );
}

export function Vignette() {
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 z-[89]"
      style={{ background: "radial-gradient(120% 90% at 50% 45%, transparent 55%, rgba(3,2,6,.55) 100%)" }}
    />
  );
}
