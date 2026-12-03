"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletReadyState, type WalletName } from "@solana/wallet-adapter-base";
import { Logo, LogoMark } from "@/components/brand/Logo";
import { Chip } from "@/components/objects/Chip";
import { Orb, OrbScene } from "@/components/three/OrbScene";
import { CATEGORIES } from "@/content/categories";

const PROFILE_KEY = "thesis:profile";
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

/**
 * Sign-up, after the Arcana reference: a light form column on the left and a
 * dark rounded showcase card on the right with the 3D emblem coin. The wallet
 * is the account; the display name and alert email are kept on this device
 * until the backend has a profile endpoint.
 */
export function SignUp({ mode, onBack, onToggleMode }: { mode: "signup" | "signin"; onBack: () => void; onToggleMode: () => void }) {
  const { wallets, wallet, select, connect, connecting, connected, publicKey, disconnect } = useWallet();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [remember, setRemember] = useState(true);
  const [pending, setPending] = useState<WalletName | null>(null);
  const [error, setError] = useState<string | null>(null);
  const signin = mode === "signin";

  useEffect(() => {
    try {
      const p = JSON.parse(localStorage.getItem(PROFILE_KEY) || "null");
      if (p?.name) setName(p.name);
      if (p?.email) setEmail(p.email);
    } catch {}
  }, []);

  const solflare = wallets.find((w) => w.adapter.name === "Solflare");
  const others = useMemo(
    () =>
      wallets.filter(
        (w) => w.adapter.name !== "Solflare" && (w.readyState === WalletReadyState.Installed || w.readyState === WalletReadyState.Loadable),
      ),
    [wallets],
  );

  // connect once the chosen wallet is selected
  useEffect(() => {
    if (!pending || wallet?.adapter.name !== pending || connected || connecting) return;
    connect()
      .then(() => setError(null))
      .catch((e: Error) => setError(e?.message?.includes("User rejected") ? "Connection cancelled in the wallet." : e?.message || "Could not connect."))
      .finally(() => setPending(null));
  }, [pending, wallet, connected, connecting, connect]);

  const nameOk = signin || name.trim().length >= 2;
  const emailOk = !email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

  const start = (w: WalletName) => {
    setError(null);
    if (!nameOk) return setError("Pick a display name of at least 2 characters.");
    if (!emailOk) return setError("That email doesn't look right.");
    if (remember && !signin) localStorage.setItem(PROFILE_KEY, JSON.stringify({ name: name.trim(), email: email.trim() }));
    setPending(w);
    select(w);
  };

  return (
    <section className="min-h-[100svh] bg-[#f2f0ec] text-ink" aria-label={signin ? "Sign in" : "Create your account"}>
      <div className="mx-auto grid min-h-[100svh] max-w-[1440px] grid-cols-1 gap-6 p-[clamp(14px,2.2vw,32px)] min-[960px]:grid-cols-[1fr_1.05fr]">
        {/* form column */}
        <div className="flex flex-col">
          <div className="flex items-center justify-between">
            <button onClick={onBack} className="inline-flex cursor-pointer items-center gap-1.5 text-[14px] font-medium text-ink/60 hover:text-ink">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M13 8H3M7 4L3 8l4 4" />
              </svg>
              Back
            </button>
            <Link href="/" className="text-[14px] font-medium text-ink/60 hover:text-ink">
              Home
            </Link>
          </div>

          {/* phones: round emblem orb on top */}
          <div className="mt-6 flex justify-center min-[960px]:hidden">
            <div className="rounded-full bg-ink p-1.5">
              <Orb variant="emblem" size="min(52vw, 240px)" glow="#8b5cf6" />
            </div>
          </div>

          <div className="mx-auto flex w-full max-w-[440px] flex-1 flex-col justify-center py-8 min-[960px]:py-0">
            <Link href="/" aria-label="Thesis home" className="inline-flex w-fit flex-col items-start gap-1">
              <LogoMark size={40} />
              <span className="font-display text-[22px] font-bold tracking-[-0.04em]">thesis</span>
            </Link>
            <h1 className="mt-7 font-display text-[clamp(30px,3vw,40px)] leading-none font-bold tracking-[-0.03em]">{signin ? "Welcome back" : "Create your account"}</h1>
            <p className="mt-2 text-[15px] text-ink/60">
              {signin ? "Connect the wallet you signed up with." : "Your wallet is your account. Name it, connect it, and you're in."}
            </p>

            {!connected ? (
              <form
                className="mt-7 grid gap-5"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (solflare) start(solflare.adapter.name);
                }}
              >
                {!signin && (
                  <>
                    <Field label="Display name" htmlFor="ob-name">
                      <span className="font-mono text-ink/45">@</span>
                      <input
                        id="ob-name"
                        value={name}
                        onChange={(e) => setName(e.target.value.replace(/\s/g, "").slice(0, 24))}
                        placeholder="satoshi"
                        autoComplete="nickname"
                        className="w-full bg-transparent outline-none placeholder:text-ink/35"
                      />
                    </Field>
                    <Field label="Email for market alerts (optional)" htmlFor="ob-email">
                      <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" className="shrink-0 text-ink/45" aria-hidden>
                        <rect x="2.5" y="4.5" width="15" height="11" rx="2" />
                        <path d="M3 6l7 5 7-5" />
                      </svg>
                      <input
                        id="ob-email"
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@domain.com"
                        autoComplete="email"
                        className="w-full bg-transparent outline-none placeholder:text-ink/35"
                      />
                    </Field>
                    <label className="flex cursor-pointer items-center gap-3 text-[14px] font-medium">
                      <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="size-[18px] accent-ink" />
                      Keep me signed in on this device
                    </label>
                  </>
                )}

                <button
                  type="submit"
                  disabled={!solflare || connecting}
                  className="flex h-[52px] cursor-pointer items-center justify-center gap-2.5 rounded-[14px] bg-ink text-[16px] font-semibold text-white shadow-[0_10px_24px_-12px_rgba(7,6,11,.6)] transition-transform hover:scale-[1.01] active:scale-[0.99] disabled:cursor-wait disabled:opacity-70"
                >
                  {solflare && <img src={solflare.adapter.icon} alt="" width={22} height={22} className="rounded-md" />}
                  {connecting && pending === "Solflare" ? "Opening Solflare…" : "Continue with Solflare"}
                </button>

                {error && (
                  <p role="alert" className="-mt-2 rounded-xl bg-[#fb7185]/12 px-3 py-2 text-[14px] text-[#b4234a]">
                    {error}
                  </p>
                )}

                <div className="grid gap-1 text-[15px]">
                  <span className="text-ink/55">
                    {signin ? "New to Thesis? " : "Already have an account? "}
                    <button type="button" onClick={onToggleMode} className="cursor-pointer font-medium text-ink hover:underline">
                      {signin ? "Create an account" : "Sign in"}
                    </button>
                  </span>
                </div>

                <div>
                  <p className="mb-3 text-[13px] text-ink/55">{others.length ? "Or use another wallet" : "Other Solana wallets appear here when installed"}</p>
                  <div className="flex flex-wrap gap-3">
                    {others.map((w) => (
                      <button
                        key={w.adapter.name}
                        type="button"
                        onClick={() => start(w.adapter.name)}
                        aria-label={`Continue with ${w.adapter.name}`}
                        title={w.adapter.name}
                        className="grid size-[68px] cursor-pointer place-items-center rounded-full bg-white shadow-[0_6px_18px_-8px_rgba(7,6,11,.25)] transition-transform hover:scale-105"
                      >
                        <img src={w.adapter.icon} alt="" width={34} height={34} className="rounded-lg" />
                      </button>
                    ))}
                  </div>
                </div>
              </form>
            ) : (
              <Connected
                address={publicKey?.toBase58() ?? ""}
                walletName={wallet?.adapter.name ?? "Wallet"}
                walletIcon={wallet?.adapter.icon}
                name={name}
                onDisconnect={() => disconnect()}
              />
            )}
          </div>
        </div>

        {/* showcase card (desktop) */}
        <Showcase />
      </div>
    </section>
  );
}

function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-2">
      <label htmlFor={htmlFor} className="text-[14px] font-semibold">
        {label}
      </label>
      <div className="flex h-[52px] items-center gap-3 rounded-[14px] bg-white px-4 text-[15px] shadow-[0_1px_0_rgba(7,6,11,.04),0_4px_14px_-8px_rgba(7,6,11,.18)] focus-within:ring-2 focus-within:ring-ink/80">
        {children}
      </div>
    </div>
  );
}

function Connected({ address, walletName, walletIcon, name, onDisconnect }: { address: string; walletName: string; walletIcon?: string; name: string; onDisconnect: () => void }) {
  return (
    <div className="mt-7 grid gap-4">
      <div className="flex items-center gap-3 rounded-[16px] bg-white p-4 shadow-[0_4px_14px_-8px_rgba(7,6,11,.18)]">
        {walletIcon && <img src={walletIcon} alt="" width={36} height={36} className="rounded-lg" />}
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-semibold">{name ? `@${name}` : walletName}</div>
          <div className="num text-[13px] text-ink/55">{short(address)}</div>
        </div>
        <button onClick={onDisconnect} className="cursor-pointer text-[13px] font-medium text-ink/55 hover:text-ink">
          Disconnect
        </button>
      </div>

      <div className="rounded-[16px] border border-dashed border-ink/20 p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-[15px] font-semibold">Verify with World ID</div>
            <div className="text-[13px] text-ink/55">Only needed to launch markets: one human, one creator pass.</div>
          </div>
          <span className="shrink-0 rounded-full bg-ink/8 px-3 py-1 font-mono text-[11px] tracking-[0.08em] text-ink/60 uppercase">Soon</span>
        </div>
        <p className="mt-2 text-[13px] text-ink/50">Verification opens once the verifier service is live. You can trade without it.</p>
      </div>

      <Link
        href="/"
        className="flex h-[52px] items-center justify-center rounded-[14px] bg-ink text-[16px] font-semibold text-white transition-transform hover:scale-[1.01]"
      >
        Enter Thesis
      </Link>
    </div>
  );
}

/** Dark rounded card with the 3D emblem coin, light beams and the notched promo card. */
function Showcase() {
  return (
    <aside className="relative hidden overflow-hidden rounded-[40px] bg-[#070709] text-white min-[960px]:block">
      {/* beams */}
      <div aria-hidden className="absolute inset-0">
        {[
          { r: "8%", w: 90, o: 0.55 },
          { r: "-6%", w: 26, o: 0.4 },
          { r: "-14%", w: 12, o: 0.3 },
        ].map((b, i) => (
          <span
            key={i}
            className="absolute top-[-30%] h-[110%] origin-top rotate-[42deg]"
            style={{
              right: b.r,
              width: b.w,
              opacity: b.o,
              background: "linear-gradient(180deg, transparent, rgba(167,180,170,.65) 30%, rgba(139,92,246,.35) 60%, transparent)",
              filter: "blur(1px)",
            }}
          />
        ))}
        {Array.from({ length: 14 }, (_, i) => (
          <span key={i} className="absolute size-[2px] rounded-full bg-white/40" style={{ left: `${(i * 37) % 100}%`, top: `${(i * 53) % 70}%` }} />
        ))}
      </div>

      <div className="absolute top-[4%] left-1/2 aspect-square w-[64%] -translate-x-1/2">
        <OrbScene variant="emblem" className="absolute inset-0" />
      </div>

      <div className="absolute inset-x-[12%] top-[50%]">
        <Logo className="text-[17px]" size={22} />
        <h2 className="mt-6 font-display text-[clamp(32px,2.8vw,44px)] leading-none font-bold tracking-[-0.03em]">Welcome to Thesis</h2>
        <p className="mt-4 max-w-[520px] text-[14px] leading-relaxed text-white/75">
          Launch prediction markets, trade them with leverage that decays to 1x before resolution, and stack live positions as collateral.
        </p>
        <p className="mt-4 text-[15px] text-white/85">Solflare first · World ID gated · Pyth-settled</p>
      </div>

      {/* notched promo card */}
      <div className="absolute inset-x-[8%] bottom-[6%] h-[24%] min-h-[180px]">
        <div className="absolute inset-0 rounded-[30px] bg-[#333336]" />
        <div className="absolute top-0 right-0 h-[32%] w-[22%] rounded-bl-[28px] bg-[#070709]" />
        <span aria-hidden className="absolute top-0 right-[22%] size-7" style={{ background: "radial-gradient(circle at 0 100%, transparent 27px, #070709 28px)" }} />
        <span aria-hidden className="absolute top-[32%] right-0 size-7" style={{ background: "radial-gradient(circle at 0 100%, transparent 27px, #070709 28px)" }} />
        <div className="relative flex h-full items-end justify-between gap-6 p-[clamp(20px,2.4vw,36px)]">
          <div>
            <h3 className="max-w-[16ch] font-display text-[clamp(20px,1.8vw,28px)] leading-[1.1] font-semibold tracking-[-0.02em]">Launch your first market</h3>
            <p className="mt-3 max-w-[34ch] text-[14px] leading-relaxed text-white/75">Post a 50 USDC bond and 100 USDC of seed liquidity. It trades the second it&apos;s live.</p>
          </div>
          <div className="flex shrink-0 -space-x-3">
            {CATEGORIES.map((c) => (
              <span key={c.id} className="rounded-full ring-2 ring-[#333336]">
                <Chip size="44px" tilt={0} color={c.accent} deep={c.deep} />
              </span>
            ))}
          </div>
        </div>
      </div>
    </aside>
  );
}
