"use client";

/**
 * The app's grid system: one 12-column bento (8 on tablets, 4 on phones) with a
 * single 16px gutter, and the cards that sit in it. Every dashboard page builds
 * from these so spacing, radii, headers and number styles line up.
 */
import Link from "next/link";
import type { LucideIcon } from "lucide-react";

// Literal class maps so Tailwind sees every span it needs.
const BASE = { 1: "col-span-1", 2: "col-span-2", 3: "col-span-3", 4: "col-span-4" } as const;
const MD = { 2: "md:col-span-2", 3: "md:col-span-3", 4: "md:col-span-4", 5: "md:col-span-5", 6: "md:col-span-6", 8: "md:col-span-8" } as const;
const LG = {
  2: "lg:col-span-2",
  3: "lg:col-span-3",
  4: "lg:col-span-4",
  5: "lg:col-span-5",
  6: "lg:col-span-6",
  7: "lg:col-span-7",
  8: "lg:col-span-8",
  9: "lg:col-span-9",
  12: "lg:col-span-12",
} as const;
const ROWS = { 2: "lg:row-span-2", 3: "lg:row-span-3" } as const;

export type Span = { base?: keyof typeof BASE; md?: keyof typeof MD; lg?: keyof typeof LG; rows?: keyof typeof ROWS };

export const spanClass = ({ base = 4, md = 8, lg = 12, rows }: Span = {}) => `${BASE[base]} ${MD[md]} ${LG[lg]} ${rows ? ROWS[rows] : ""}`;

export function Bento({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`grid grid-flow-row-dense grid-cols-4 gap-4 md:grid-cols-8 lg:grid-cols-12 ${className}`}>{children}</div>;
}

export function Cell({ span, children, className = "" }: { span?: Span; children: React.ReactNode; className?: string }) {
  return <div className={`min-w-0 ${spanClass(span)} ${className}`}>{children}</div>;
}

/** A glass card with the standard header: title left, a "See all"-style action right. */
export function Card({
  title,
  action,
  span,
  children,
  className = "",
  bodyClassName = "",
  id,
}: {
  title?: React.ReactNode;
  action?: React.ReactNode;
  span?: Span;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  id?: string;
}) {
  return (
    <section id={id} className={`glass flex min-w-0 flex-col rounded-[24px] p-5 ${span ? spanClass(span) : ""} ${className}`}>
      {(title || action) && (
        <header className="mb-4 flex min-h-8 items-center justify-between gap-3">
          {title && <h2 className="text-[15px] font-semibold tracking-tight text-white/90">{title}</h2>}
          {action}
        </header>
      )}
      <div className={`flex min-h-0 flex-1 flex-col ${bodyClassName}`}>{children}</div>
    </section>
  );
}

export function CardLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="text-[13px] font-medium text-white/60 transition hover:text-white">
      {children}
    </Link>
  );
}

/** Stat tile: label and badge on top, icon and a big mono number on the bottom row. */
export function StatTile({
  label,
  value,
  unit,
  icon: Icon,
  badge,
  badgeTone = "yes",
  span,
  hint,
}: {
  label: string;
  value: React.ReactNode;
  unit?: React.ReactNode;
  icon: LucideIcon;
  badge?: React.ReactNode;
  badgeTone?: "yes" | "no" | "amber" | "muted";
  span?: Span;
  hint?: string;
}) {
  const tones = { yes: "bg-yes/90 text-ink", no: "bg-no/90 text-ink", amber: "bg-amber/90 text-ink", muted: "bg-white/12 text-white/80" } as const;
  return (
    <section className={`glass flex min-h-[132px] min-w-0 flex-col justify-between rounded-[24px] p-5 ${span ? spanClass(span) : ""}`} title={hint}>
      <div className="flex items-start justify-between gap-2">
        <span className="text-[13px] text-white/70">{label}</span>
        {badge !== undefined && badge !== null && <span className={`num rounded-full px-2 py-0.5 text-[11px] font-bold ${tones[badgeTone]}`}>{badge}</span>}
      </div>
      <div className="mt-4 flex items-end justify-between gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-full border border-white/12 bg-white/[.06] text-white/75">
          <Icon size={18} strokeWidth={1.8} aria-hidden />
        </span>
        <span className="num min-w-0 truncate text-right text-[clamp(26px,2.6vw,36px)] leading-none font-semibold tracking-tight">
          {value}
          {unit && <span className="ml-0.5 text-[0.5em] font-medium text-white/60">{unit}</span>}
        </span>
      </div>
    </section>
  );
}

/** Header pill, e.g. the date or "Live markets 12". */
export function Chip({ icon: Icon, children, value, tone }: { icon?: LucideIcon; children: React.ReactNode; value?: React.ReactNode; tone?: "yes" | "amber" | "no" }) {
  const v = tone === "yes" ? "bg-yes/15 text-yes" : tone === "amber" ? "bg-amber/15 text-amber" : tone === "no" ? "bg-no/15 text-no" : "bg-white/10 text-white";
  return (
    <span className="glass inline-flex h-10 items-center gap-2 rounded-full pr-1.5 pl-4 text-[13px] text-white/85">
      {Icon && <Icon size={15} strokeWidth={1.8} aria-hidden className="text-white/70" />}
      <span className={value === undefined ? "pr-2.5" : ""}>{children}</span>
      {value !== undefined && <span className={`num rounded-full px-2.5 py-1 text-[12px] font-semibold ${v}`}>{value}</span>}
    </span>
  );
}

/** Page header: chips row, big title, one-line subtitle, and an optional right slot. */
export function PageHead({ chips, title, sub, right }: { chips?: React.ReactNode; title: React.ReactNode; sub?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="mb-5">
      {chips && <div className="mb-5 flex flex-wrap items-center gap-2">{chips}</div>}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-[clamp(30px,4vw,46px)] leading-[1.05] font-bold tracking-[-0.02em]">{title}</h1>
          {sub && <p className="mt-2 max-w-2xl text-[15px] text-white/60">{sub}</p>}
        </div>
        {right}
      </div>
    </div>
  );
}

/** A small ring showing a 0–1 share, number in the middle (for list rows). */
export function Ring({ value, color, size = 40, label }: { value: number; color: string; size?: number; label: React.ReactNode }) {
  const r = (size - 5) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value));
  return (
    <span className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,.1)" strokeWidth="2.5" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeDasharray={`${c * v} ${c}`} className="transition-[stroke-dasharray] duration-700" />
      </svg>
      <span className="num absolute text-[10px] font-semibold">{label}</span>
    </span>
  );
}

/** Segmented bar with each segment's share above it and a legend below. */
export function SegBar({ parts }: { parts: Array<{ label: string; value: number; color: string; text?: string }> }) {
  const total = parts.reduce((s, p) => s + Math.max(0, p.value), 0);
  const shown = parts.filter((p) => p.value > 0);
  if (!total) return null;
  return (
    <div>
      <div className="flex gap-1.5">
        {shown.map((p) => (
          <div key={p.label} className="min-w-[28px]" style={{ flexGrow: p.value, flexBasis: 0 }}>
            <div className="num mb-2 text-[15px] text-white/90">{p.text ?? `${Math.round((p.value / total) * 100)}%`}</div>
            <div className="h-9 rounded-[12px] shadow-[inset_0_1px_0_rgba(255,255,255,.3)]" style={{ background: p.color }} />
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-white/60">
        {shown.map((p) => (
          <span key={p.label} className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full" style={{ background: p.color }} />
            {p.label}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Thin progress bar for list cards. */
export function Progress({ value, color = "#8b5cf6" }: { value: number; color?: string }) {
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
      <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%`, background: color }} />
    </div>
  );
}
