/**
 * Percsmarket mark: a capsule split into two halves — one filled, one hollow —
 * so YES and NO are the two halves of the same pill.
 */
export function LogoMark({ size = 28, className = "" }: { size?: number | string; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" className={className} aria-hidden>
      <g transform="rotate(-35 16 16)">
        <path d="M16 9.2H10.4a6.8 6.8 0 0 0 0 13.6H16z" fill="currentColor" />
        <path d="M16 10.8h5.6a5.2 5.2 0 0 1 0 10.4H16z" stroke="currentColor" strokeWidth="3.2" strokeLinejoin="round" />
        <path d="M8.6 13.2a3.4 3.4 0 0 1 3-1.8" stroke="var(--logo-shine, rgba(7,6,11,.35))" strokeWidth="1.6" strokeLinecap="round" />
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
