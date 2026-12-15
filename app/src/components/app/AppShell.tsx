"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Logo } from "@/components/brand/Logo";
import { Aurora } from "@/components/fx/Aurora";
import { Grain } from "@/components/fx/Grain";
import { useChain } from "@/lib/chain/ChainProvider";
import { useWalletBalances } from "@/lib/chain/hooks";
import { usd } from "@/lib/format";
import { useSlip } from "@/lib/slip";
import { FaucetButton } from "./FaucetButton";
import { NavMenu } from "./NavMenu";
import { TourHost } from "./Tour";
import { startTour } from "@/lib/tour";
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
  const usdc = balances.data?.usdc ?? 0n;

  const link = (n: (typeof NAV)[number]) => {
    const active = path === n.href || path.startsWith(n.href + "/");
    return (
      <Link
        key={n.href}
        href={n.href}
        data-tour={`nav-${n.label.toLowerCase()}`}
        className={`relative rounded-full px-4 py-1.5 transition-colors ${active ? "bg-white text-ink" : "text-white/75 hover:bg-white/10 hover:text-white"}`}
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
            <button type="button" onClick={startTour} aria-label="Take the tour" title="Take the tour" className="pm-fill pm-fill-light glass hidden size-10 cursor-pointer items-center justify-center rounded-full text-[15px] font-semibold min-[960px]:inline-flex">
              ?
            </button>
            <NavMenu className="min-[960px]:hidden" links={NAV.map((n) => ({ ...n, badge: n.href === "/parlay" ? picks.length : undefined }))}>
              <div className="pm-drawer-section">
                <span className="text-[12px] font-semibold tracking-[.08em] text-white/50 uppercase">Wallet</span>
                {owner && (
                  <div className="num flex items-center justify-between text-[14px] text-white/60">
                    <span>Wallet USDC</span>
                    <span className="font-semibold text-white">{usd(usdc)}</span>
                  </div>
                )}
                <WalletButton />
                {owner && <FaucetButton className="w-full justify-center" />}
              </div>
              <div className="pm-drawer-section">
                <button type="button" onClick={startTour} className="pm-fill pm-fill-light h-11 cursor-pointer rounded-full border border-white/15 text-[14px] font-semibold">
                  Take the tour
                </button>
              </div>
            </NavMenu>
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-[1280px] px-4 pt-6 pb-24 sm:px-6">{children}</main>
      <BetSlipDock />
      <TourHost />
      <TxToast />
    </div>
  );
}
