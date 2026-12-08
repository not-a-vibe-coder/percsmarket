/**
 * Percsmarket mark: a geometric lowercase "p" (a stem and a ring bowl) with a
 * solid dot in the bowl, like a position marked on an odds dial.
 * Single colour (currentColor), so it works on any background at any size.
 */
export function LogoMark({ size = 28, className = "" }: { size?: number | string; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" className={className} aria-hidden>
      <rect x="5" y="5" width="5" height="23" rx="2.5" fill="currentColor" />
      <circle cx="17.5" cy="13.5" r="6" stroke="currentColor" strokeWidth="5" />
      <circle cx="17.5" cy="13.5" r="1.6" fill="currentColor" />
    </svg>
  );
}

export function Wordmark({ className = "" }: { className?: string }) {
  return <span className={`font-display font-semibold tracking-[-0.03em] ${className}`}>percsmarket</span>;
}

export function Logo({ className = "", size = 24 }: { className?: string; size?: number }) {
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`}>
      <LogoMark size={size} />
      <Wordmark className="text-[1.1em]" />
    </span>
  );
}
