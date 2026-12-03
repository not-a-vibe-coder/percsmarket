/**
 * Animated aurora: four soft blobs (violet / pink / cyan / amber) drifting on
 * long, out-of-phase loops. Pure CSS so it costs nothing on the main thread.
 */
const BLOBS = [
  { c: "#8b5cf6", x: "12%", y: "8%", s: "58vmax", d: "26s", k: "a" },
  { c: "#ec4899", x: "62%", y: "4%", s: "48vmax", d: "31s", k: "b" },
  { c: "#22d3ee", x: "48%", y: "58%", s: "52vmax", d: "29s", k: "c" },
  { c: "#f59e0b", x: "-6%", y: "62%", s: "40vmax", d: "34s", k: "d" },
] as const;

export function Aurora({ intensity = 0.55, className = "" }: { intensity?: number; className?: string }) {
  return (
    <div aria-hidden className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}>
      {BLOBS.map((b) => (
        <span
          key={b.k}
          className={`aurora-blob aurora-${b.k}`}
          style={{
            left: b.x,
            top: b.y,
            width: b.s,
            height: b.s,
            background: `radial-gradient(circle at 50% 50%, ${b.c} 0%, transparent 62%)`,
            opacity: intensity,
            animationDuration: b.d,
          }}
        />
      ))}
      <style>{`
        .aurora-blob{position:absolute;border-radius:50%;filter:blur(40px);mix-blend-mode:screen;will-change:transform;animation:aurora-a 28s ease-in-out infinite alternate}
        .aurora-b{animation-name:aurora-b}.aurora-c{animation-name:aurora-c}.aurora-d{animation-name:aurora-d}
        @keyframes aurora-a{0%{transform:translate3d(0,0,0) scale(1)}50%{transform:translate3d(14vw,8vh,0) scale(1.15)}100%{transform:translate3d(-6vw,16vh,0) scale(.92)}}
        @keyframes aurora-b{0%{transform:translate3d(0,0,0) scale(1)}50%{transform:translate3d(-18vw,12vh,0) scale(.9)}100%{transform:translate3d(-4vw,-6vh,0) scale(1.12)}}
        @keyframes aurora-c{0%{transform:translate3d(0,0,0) scale(1.05)}50%{transform:translate3d(10vw,-14vh,0) scale(.95)}100%{transform:translate3d(-14vw,-4vh,0) scale(1.1)}}
        @keyframes aurora-d{0%{transform:translate3d(0,0,0) scale(.95)}50%{transform:translate3d(16vw,-10vh,0) scale(1.1)}100%{transform:translate3d(6vw,6vh,0) scale(1)}}
      `}</style>
    </div>
  );
}
