/**
 * Percsmarket mark: a tilted pill (percs) split into two halves, YES solid and
 * NO translucent, with a small gap between them. Single colour (currentColor).
 */
export function LogoMark({ size = 28, className = "" }: { size?: number | string; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" className={className} aria-hidden>
      <g transform="rotate(-40 16 16)">
        <path d="M15.2 9.5H10a6.5 6.5 0 0 0 0 13h5.2z" fill="currentColor" />
        <path d="M16.8 9.5H22a6.5 6.5 0 0 1 0 13h-5.2z" fill="currentColor" fillOpacity=".45" />
      </g>
    </svg>
  );
}

export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`font-display font-bold tracking-[-0.045em] ${className}`}>
      percs<span className="font-medium opacity-70">market</span>
    </span>
  );
}

export function Logo({ className = "", size = 26 }: { className?: string; size?: number }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <LogoMark size={size} />
      <Wordmark className="text-[1.15em]" />
    </span>
  );
}
