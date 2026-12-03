import { LogoMark } from "@/components/brand/Logo";

/**
 * A betting chip drawn in CSS: striped conic rim, inner disc, pill stamp and a
 * stacked-edge shadow so it reads as a thick 3D token. Size it with `size`
 * (any CSS length); everything inside scales in em.
 */
export function Chip({
  size = "6rem",
  color,
  deep,
  label,
  tilt = 52,
  className = "",
  style,
}: {
  size?: string;
  color: string;
  deep: string;
  /** Centre text; defaults to the pill mark. */
  label?: string;
  /** rotateX in degrees; 0 = face-on. */
  tilt?: number;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <span
      aria-hidden
      className={`relative inline-block ${className}`}
      style={{ width: size, height: size, fontSize: size, perspective: "6em", ...style }}
    >
      <span
        className="absolute inset-0 rounded-full"
        style={{
          transform: `rotateX(${tilt}deg)`,
          background: `radial-gradient(circle at 32% 28%, rgba(255,255,255,.55), transparent 38%),
            radial-gradient(circle, ${color} 0 54%, transparent 54.5%),
            repeating-conic-gradient(from 8deg, ${color} 0 18deg, #fff 18deg 30deg)`,
          boxShadow: `0 0.02em 0 ${deep}, 0 0.04em 0 ${deep}, 0 0.06em 0 ${deep}, 0 0.08em 0 ${deep},
            0 0.18em 0.28em rgba(0,0,0,.35), inset 0 0 0 0.012em rgba(255,255,255,.6)`,
        }}
      >
        <span
          className="absolute inset-[22%] grid place-items-center rounded-full font-display font-bold text-white"
          style={{
            fontSize: "0.24em",
            border: "0.03em dashed rgba(255,255,255,.7)",
            textShadow: "0 0.04em 0.1em rgba(0,0,0,.3)",
          }}
        >
          {label ?? <LogoMark size="1.6em" />}
        </span>
      </span>
    </span>
  );
}
