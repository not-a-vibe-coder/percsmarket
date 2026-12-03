import { LogoMark } from "@/components/brand/Logo";
/**
 * A parlay ticket stub: glass slip with punched side notches, a perforation
 * line and mono odds. Width-driven; inner type scales in em.
 */
export function Ticket({
  width = "11rem",
  leg,
  title,
  side,
  price,
  accent,
  className = "",
  style,
}: {
  width?: string;
  leg: string;
  title: string;
  side: "YES" | "NO";
  price: string;
  accent: string;
  className?: string;
  style?: React.CSSProperties;
}) {
  const notch = "radial-gradient(circle at 0 62%, transparent 0.42em, #000 0.44em) left / 51% 100% no-repeat, radial-gradient(circle at 100% 62%, transparent 0.42em, #000 0.44em) right / 51% 100% no-repeat";
  return (
    <span
      aria-hidden
      className={`relative inline-block ${className}`}
      style={{ width, fontSize: `calc(${width} / 11)`, ...style }}
    >
      <span
        className="block overflow-hidden rounded-[0.9em] text-white"
        style={{
          aspectRatio: "1.55",
          background: `linear-gradient(150deg, rgba(255,255,255,.34), rgba(255,255,255,.12) 55%, rgba(255,255,255,.2))`,
          backdropFilter: "blur(10px) saturate(140%)",
          WebkitBackdropFilter: "blur(10px) saturate(140%)",
          boxShadow: "inset 0 1px 0 rgba(255,255,255,.55), inset 0 0 0 0.5px rgba(255,255,255,.35), 0 0.9em 1.6em -0.6em rgba(0,0,0,.45)",
          mask: notch,
          WebkitMask: notch,
          padding: "0.85em 1em",
        }}
      >
        <span className="flex items-center justify-between font-mono text-[0.78em] tracking-[0.12em] opacity-80">
          <span>{leg}</span>
          <LogoMark size="1.3em" />
        </span>
        <span className="mt-[0.45em] block font-display text-[1.25em] leading-[1.05] font-semibold tracking-[-0.02em]">{title}</span>
        <span
          className="absolute right-[1em] left-[1em] border-t border-dashed border-white/45"
          style={{ top: "62%" }}
        />
        <span className="absolute right-[1em] bottom-[0.8em] left-[1em] flex items-center justify-between font-mono text-[0.9em]">
          <span className="rounded-full px-[0.55em] py-[0.1em] font-bold text-[#07060b]" style={{ background: side === "YES" ? "#4ade80" : "#fb7185" }}>
            {side}
          </span>
          <span className="font-bold" style={{ color: accent }}>
            {price}
          </span>
        </span>
      </span>
    </span>
  );
}
