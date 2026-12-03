"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Logo } from "@/components/brand/Logo";
import { useLenis } from "@/components/providers/SmoothScroll";

const LINKS = [
  { href: "#how", label: "How it works" },
  { href: "#markets", label: "Markets" },
  { href: "#parlays", label: "Parlays" },
  { href: "#manifesto", label: "Why" },
] as const;

/** Fixed top bar: wordmark, section links and the app entry. */
export function SiteNav() {
  const lenis = useLenis();
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const on = () => setShown(true);
    if ((window as { __thesisIntroDone?: boolean }).__thesisIntroDone) on();
    else window.addEventListener("thesis:intro-done", on, { once: true });
    return () => window.removeEventListener("thesis:intro-done", on);
  }, []);

  const go = (e: React.MouseEvent<HTMLAnchorElement>, href: string) => {
    const el = document.querySelector(href);
    if (!el) return;
    e.preventDefault();
    if (lenis) lenis.scrollTo(el as HTMLElement, { duration: 1.4 });
    else el.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <header
      className={`fixed inset-x-0 top-0 z-[60] flex h-[72px] items-center justify-between px-[clamp(16px,3.4vw,50px)] text-white transition-[opacity,translate] duration-1000 ease-[cubic-bezier(.22,.8,.3,1)] max-[820px]:h-[60px] ${
        shown ? "translate-y-0 opacity-100" : "-translate-y-3 opacity-0"
      }`}
    >
      <Link href="/" aria-label="Thesis home" className="text-[19px] [text-shadow:0_1px_6px_rgba(20,8,40,.25)]">
        <Logo />
      </Link>
      <nav aria-label="Sections" className="glass hidden items-center gap-1 rounded-full p-1 text-[14px] font-medium min-[900px]:flex">
        {LINKS.map((l) => (
          <a key={l.href} href={l.href} onClick={(e) => go(e, l.href)} className="rounded-full px-4 py-1.5 text-white/80 transition-colors hover:bg-white/10 hover:text-white">
            {l.label}
          </a>
        ))}
      </nav>
      <Link
        href="/onboarding"
        className="inline-flex h-10 items-center gap-2 rounded-full bg-white px-4 text-[14px] font-semibold text-[#07060b] transition-transform hover:scale-[1.03] active:scale-95"
      >
        Launch app
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M3 8h10M9 4l4 4-4 4" />
        </svg>
      </Link>
    </header>
  );
}
