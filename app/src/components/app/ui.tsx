"use client";

/** Small shared pieces for the app pages: glass panels, buttons, inputs, tabs. */
import Link from "next/link";
import { forwardRef } from "react";

export function Panel({ title, action, children, className = "" }: { title?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`glass rounded-[24px] p-5 ${className}`}>
      {(title || action) && (
        <header className="mb-4 flex items-center justify-between gap-3">
          {title && <h2 className="text-[15px] font-semibold tracking-tight text-white/90">{title}</h2>}
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: "primary" | "ghost" | "yes" | "no" | "danger"; busy?: boolean; size?: "sm" | "md" };

export const Button = forwardRef<HTMLButtonElement, BtnProps>(function Button({ tone = "primary", busy, size = "md", className = "", children, disabled, ...rest }, ref) {
  const tones = {
    primary: "pm-fill bg-white text-ink",
    ghost: "pm-fill pm-fill-light bg-white/8 text-white border border-white/15",
    yes: "pm-fill pm-fill-light bg-yes text-ink",
    no: "pm-fill pm-fill-light bg-no text-ink",
    danger: "pm-fill bg-no/15 text-no border border-no/40",
  } as const;
  const sizes = { sm: "h-8 px-3 text-[13px]", md: "h-11 px-5 text-[14px]" } as const;
  return (
    <button
      ref={ref}
      disabled={disabled || busy}
      className={`inline-flex cursor-pointer items-center justify-center gap-2 rounded-full font-semibold transition disabled:cursor-not-allowed disabled:opacity-45 ${tones[tone]} ${sizes[size]} ${className}`}
      {...rest}
    >
      {busy && <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />}
      {children}
    </button>
  );
});

export function AmountInput({
  value,
  onChange,
  label,
  hint,
  max,
  suffix = "USDC",
  invalid,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  hint?: React.ReactNode;
  max?: () => void;
  suffix?: string;
  invalid?: boolean;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 flex items-center justify-between text-[12px] text-white/60">
        <span>{label}</span>
        {hint}
      </span>
      <span className={`flex items-center gap-2 rounded-2xl border bg-black/25 px-4 py-3 focus-within:border-white/40 ${invalid ? "border-no/60" : "border-white/12"}`}>
        <input
          inputMode="decimal"
          placeholder="0.00"
          value={value}
          onChange={(e) => onChange(e.target.value.replace(/[^0-9.]/g, ""))}
          className="num w-full min-w-0 bg-transparent text-[20px] font-semibold text-white outline-none placeholder:text-white/25"
        />
        {max && (
          <button type="button" onClick={max} className="cursor-pointer rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white/80 hover:bg-white/20">
            MAX
          </button>
        )}
        <span className="text-[13px] font-medium text-white/50">{suffix}</span>
      </span>
    </label>
  );
}

export function Tabs<T extends string>({ value, onChange, items, className = "", tour }: { value: T; onChange: (v: T) => void; items: ReadonlyArray<{ id: T; label: React.ReactNode; tour?: string }>; className?: string; tour?: string }) {
  return (
    <div role="tablist" data-tour={tour} className={`flex rounded-full bg-black/25 p-1 ${className}`}>
      {items.map((i) => (
        <button
          key={i.id}
          role="tab"
          data-tour={i.tour}
          aria-selected={value === i.id}
          onClick={() => onChange(i.id)}
          className={`flex-1 cursor-pointer rounded-full px-3 py-1.5 text-[13px] font-semibold transition ${value === i.id ? "bg-white text-ink" : "text-white/65 hover:text-white"}`}
        >
          {i.label}
        </button>
      ))}
    </div>
  );
}

export function Stat({ label, value, tone }: { label: string; value: React.ReactNode; tone?: "yes" | "no" | "warn" }) {
  const c = tone === "yes" ? "text-yes" : tone === "no" ? "text-no" : tone === "warn" ? "text-amber" : "text-white";
  return (
    <div>
      <div className="text-[11px] tracking-wide text-white/50 uppercase">{label}</div>
      <div className={`num mt-0.5 text-[16px] font-semibold ${c}`}>{value}</div>
    </div>
  );
}

export function Empty({ title, body, cta }: { title: string; body?: React.ReactNode; cta?: { href: string; label: string } }) {
  return (
    <div className="rounded-[20px] border border-dashed border-white/15 px-6 py-10 text-center">
      <p className="font-semibold text-white/85">{title}</p>
      {body && <p className="mx-auto mt-1.5 max-w-sm text-[14px] text-white/55">{body}</p>}
      {cta && (
        <Link href={cta.href} className="pm-fill mt-4 inline-flex rounded-full bg-white px-4 py-2 text-[13px] font-semibold text-ink">
          {cta.label}
        </Link>
      )}
    </div>
  );
}

/** A clear, never-silent reason an action is blocked (CLAUDE.md §5). */
export function Blocked({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl border border-amber/30 bg-amber/10 px-3 py-2 text-[13px] text-amber">{children}</p>;
}

export function SideBadge({ side }: { side: "yes" | "no" }) {
  return <span className={`num rounded-full px-2 py-0.5 text-[11px] font-bold text-ink ${side === "yes" ? "bg-yes" : "bg-no"}`}>{side.toUpperCase()}</span>;
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-2xl bg-white/6 ${className}`} />;
}
