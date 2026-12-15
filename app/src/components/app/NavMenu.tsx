"use client";

/**
 * Hamburger menu for phones and tablets, after Sirri's NavDrawer: a glass panel that slides in
 * slowly from the right over a dimmed page, its sections easing in one after another. Portalled
 * to <body> because the header's backdrop-filter would become the containing block of a fixed
 * panel. Escape, the backdrop, the close button or following a link closes it; focus is trapped
 * inside while open and returns to the button on close; page scroll is locked.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

export interface MenuLink {
  href: string;
  label: string;
  badge?: number;
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function NavMenu({ links, children, className = "" }: { links: readonly MenuLink[]; children?: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const path = usePathname();

  useEffect(() => setMounted(true), []);
  useEffect(() => setOpen(false), [path]);
  // let other parts of the app (the tour) close the menu
  useEffect(() => {
    const close = () => setOpen(false);
    window.addEventListener("pm:close-menu", close);
    return () => window.removeEventListener("pm:close-menu", close);
  }, []);

  useEffect(() => {
    if (!open) return;
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return setOpen(false);
      if (e.key !== "Tab" || !panel.current) return;
      const els = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      if (!els.length) return;
      const first = els[0]!;
      const last = els[els.length - 1]!;
      if (e.shiftKey && (document.activeElement === first || !panel.current.contains(document.activeElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !panel.current.contains(document.activeElement))) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    const btn = button.current;
    return () => {
      document.body.style.overflow = before;
      window.removeEventListener("keydown", onKey);
      btn?.focus({ preventScroll: true });
    };
  }, [open]);

  // following any link inside closes the panel (same-page links don't change the path)
  const onPanelClick = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest("a")) setOpen(false);
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={() => setOpen(true)}
        className={`pm-fill pm-fill-light glass relative inline-flex size-10 cursor-pointer items-center justify-center rounded-full ${className}`}
        aria-label={links.some((l) => l.badge) ? "Open menu (slip has picks)" : "Open menu"}
        aria-expanded={open}
        aria-controls={id}
        data-tour="menu"
      >
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden>
          <path d="M4 7h16M4 12h16M10 17h10" />
        </svg>
        {links.some((l) => l.badge) && <span className="absolute top-2 right-2 size-2 rounded-full bg-pink ring-2 ring-ink" aria-hidden />}
      </button>
      {mounted &&
        createPortal(
          <div className={`pm-drawer-root ${open ? "open" : ""}`} inert={!open}>
            <div className="pm-drawer-backdrop" onClick={() => setOpen(false)} aria-hidden />
            <div ref={panel} id={id} className="pm-drawer" role="dialog" aria-modal="true" aria-label="Menu" onClick={onPanelClick}>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[12px] font-semibold tracking-[.08em] text-white/50 uppercase">Menu</span>
                <button type="button" onClick={() => setOpen(false)} aria-label="Close menu" className="pm-fill pm-fill-light glass inline-flex size-10 cursor-pointer items-center justify-center rounded-full text-[22px] leading-none">
                  ×
                </button>
              </div>
              <div className="pm-drawer-body">
                <nav aria-label="App menu" className="flex flex-col">
                  {links.map((l, i) => {
                    const active = path === l.href || path.startsWith(l.href + "/");
                    return (
                      <Link key={l.href} href={l.href} aria-current={active ? "page" : undefined} className={`pm-drawer-link ${active ? "text-white" : "text-white/70"}`}>
                        <span className="num text-[12px] font-medium tracking-normal text-white/40">0{i + 1}</span>
                        <span className="min-w-0 flex-1 truncate">{l.label}</span>
                        {l.badge ? <span className="num self-center rounded-full bg-pink px-2 text-[12px] font-bold tracking-normal text-white">{l.badge}</span> : null}
                        {active && <span className="size-2 self-center rounded-full bg-pink" aria-hidden />}
                      </Link>
                    );
                  })}
                </nav>
                {children}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
