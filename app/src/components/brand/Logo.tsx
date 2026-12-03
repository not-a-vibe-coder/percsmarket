/**
 * Thesis mark: a θ. It reads as a coin split into two halves — YES above the
 * bar, NO below — which is the whole product in one glyph.
 */
export function LogoMark({ size = 28, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" className={className} aria-hidden>
      <ellipse cx="16" cy="16" rx="11.5" ry="13.5" stroke="currentColor" strokeWidth="3.2" />
      <path d="M5.6 16h20.8" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" />
      <circle cx="21.5" cy="10.2" r="1.9" fill="currentColor" />
    </svg>
  );
}

export function Logo({ className = "", size = 26 }: { className?: string; size?: number }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <LogoMark size={size} />
      <span className="font-display text-[1.15em] font-bold tracking-[-0.04em]">thesis</span>
    </span>
  );
}
