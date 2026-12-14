"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "@/components/brand/Logo";
import { Aurora } from "@/components/fx/Aurora";
import { Grain } from "@/components/fx/Grain";
import { useChain } from "@/lib/chain/ChainProvider";
import { useWalletBalances } from "@/lib/chain/hooks";
import { usd } from "@/lib/format";
import { useSlip } from "@/lib/slip";
import { FaucetButton } from "./FaucetButton";
import { TxToast } from "./TxToast";
import { BetSlipDock } from "./BetSlipDock";
import { WalletButton } from "./WalletButton";

const NAV = [
  { href: "/markets", label: "Markets" },
  { href: "/parlay", label: "Parlay" },
  { href: "/portfolio", label: "Portfolio" },
  { href: "/vault", label: "Vault" },
  { href: "/create", label: "Create" },
] as const;

export function AppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { owner } = useChain();
  const { picks } = useSlip();
  const balances = useWalletBalances();
  const [menu, setMenu] = useState(false);
  const usdc = balances.data?.usdc ?? 0n;

  // drawer: close on Escape, lock page scroll while open
  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenu(false);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  const link = (n: (typeof NAV)[number], mobile = false) => {
    const active = path === n.href || path.startsWith(n.href + "/");
    return (
      <Link
        key={n.href}
        href={n.href}
        onClick={() => setMenu(false)}
        className={`relative rounded-full px-4 py-1.5 transition-colors ${mobile ? "block text-[16px]" : ""} ${active ? "bg-white text-ink" : "text-white/75 hover:bg-white/10 hover:text-white"}`}
      >
        {n.label}
        {n.href === "/parlay" && picks.length > 0 && (
          <span className={`num ml-1.5 rounded-full px-1.5 text-[11px] font-bold ${active ? "bg-ink text-white" : "bg-pink text-white"}`}>{picks.length}</span>
        )}
      </Link>
    );
  };

  return (
    <div className="relative min-h-[100svh] overflow-x-clip bg-ink text-white">
      <div className="fixed inset-0 -z-0">
        <Aurora intensity={0.22} />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_40%,rgba(0,0,0,.65))]" />
      </div>
      <Grain />

      <header className="sticky top-0 z-40 border-b border-white/8 bg-ink/55 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-[1280px] items-center gap-4 px-4 sm:px-6">
          <Link href="/" aria-label="Percsmarket home" className="shrink-0 text-[19px]">
            <Logo />
          </Link>
          <nav aria-label="App" className="glass hidden items-center gap-1 rounded-full p-1 text-[14px] font-medium min-[960px]:flex">
            {NAV.map((n) => link(n))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            {owner && (
              <span className="glass num hidden h-10 items-center rounded-full px-4 text-[13px] font-semibold sm:inline-flex" title="Wallet USDC">
                {usd(usdc)}
              </span>
            )}
            {owner && usdc < 50_000_000n && (
              <>
                <span className="hidden sm:contents">
                  <FaucetButton />
                </span>
                <span className="contents sm:hidden">
                  <FaucetButton compact />
                </span>
              </>
            )}
            <WalletButton />
            <button onClick={() => setMenu((m) => !m)} className="glass inline-flex size-10 cursor-pointer items-center justify-center rounded-full min-[960px]:hidden" aria-label="Menu" aria-expanded={menu}>
              <svg width="18" height="18" viewBox="0 0 18 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
                {menu ? <path d="M4 4l10 10M14 4L4 14" /> : <path d="M3 5h12M3 9h12M3 13h12" />}
              </svg>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile drawer: outside the header, whose backdrop-filter would trap position:fixed */}
      <div className={`fixed inset-0 z-50 min-[960px]:hidden ${menu ? "" : "pointer-events-none"}`} aria-hidden={!menu}>
        <button
          tabIndex={-1}
          aria-label="Close menu"
          onClick={() => setMenu(false)}
          className={`absolute inset-0 cursor-default bg-black/55 backdrop-blur-[2px] transition-opacity duration-300 ${menu ? "opacity-100" : "opacity-0"}`}
        />
        <aside
          inert={!menu}
          className={`absolute inset-y-0 right-0 flex w-[65vw] flex-col border-l border-white/12 bg-ink/90 shadow-[-20px_0_60px_-20px_rgba(0,0,0,.8)] backdrop-blur-xl transition-transform duration-300 ease-[cubic-bezier(.22,1,.36,1)] ${menu ? "translate-x-0" : "translate-x-full"}`}
        >
          <div className="flex h-16 items-center justify-end px-4">
            <button onClick={() => setMenu(false)} className="glass inline-flex size-10 cursor-pointer items-center justify-center rounded-full" aria-label="Close menu" tabIndex={menu ? 0 : -1}>
              <svg width="18" height="18" viewBox="0 0 18 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
                <path d="M4 4l10 10M14 4L4 14" />
              </svg>
            </button>
          </div>
          <nav aria-label="App menu" className="grid gap-1 px-4 font-medium">
            {NAV.map((n) => link(n, true))}
          </nav>
          {owner && (
            <div className="mt-auto space-y-2 border-t border-white/8 p-4">
              <div className="num flex items-center justify-between text-[13px] text-white/60">
                <span>Wallet USDC</span>
                <span className="font-semibold text-white">{usd(usdc)}</span>
              </div>
              <FaucetButton className="w-full justify-center" />
            </div>
          )}
        </aside>
      </div>

      <main className="relative z-10 mx-auto max-w-[1280px] px-4 pt-6 pb-24 sm:px-6">{children}</main>
      <BetSlipDock />
      <TxToast />
    </div>
  );
}
