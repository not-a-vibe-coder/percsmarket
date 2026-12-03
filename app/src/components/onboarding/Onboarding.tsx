"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { InfoPage, INFO_PAGES } from "./InfoPage";
import { SignUp } from "./SignUp";

const TOTAL = 3;

/**
 * Three-page onboarding: two info pages, then sign-up. The step lives in the
 * URL (?step=1..3) so back/forward and deep links work.
 */
export function Onboarding() {
  const router = useRouter();
  const params = useSearchParams();
  const fromUrl = Math.min(TOTAL, Math.max(1, Number(params.get("step")) || 1));
  const [step, setStep] = useState(fromUrl);
  const [dir, setDir] = useState<1 | -1>(1);
  const mode = params.get("mode") === "signin" ? "signin" : "signup";

  useEffect(() => {
    setDir(fromUrl >= step ? 1 : -1);
    setStep(fromUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromUrl]);

  const go = useCallback(
    (n: number, extra = "") => {
      const s = Math.min(TOTAL, Math.max(1, n));
      router.push(`/onboarding?step=${s}${extra}`, { scroll: false });
    },
    [router],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input,textarea")) return;
      if (e.key === "ArrowRight" && step < TOTAL) go(step + 1);
      if (e.key === "ArrowLeft" && step > 1) go(step - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step, go]);

  // swipe between the info pages
  const down = useRef<{ x: number; y: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    if (step < TOTAL) down.current = { x: e.clientX, y: e.clientY };
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = down.current;
    down.current = null;
    if (!d) return;
    const dx = e.clientX - d.x;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(e.clientY - d.y)) go(step + (dx < 0 ? 1 : -1));
  };

  return (
    <div className="relative min-h-[100svh] overflow-hidden" onPointerDown={onPointerDown} onPointerUp={onPointerUp}>
      <div key={step} className={dir > 0 ? "ob-in-fwd" : "ob-in-back"}>
        {step < TOTAL ? (
          <InfoPage
            page={INFO_PAGES[step - 1]!}
            index={step}
            total={TOTAL}
            onNext={() => go(step + 1)}
            onSignIn={() => go(TOTAL, "&mode=signin")}
            onSkip={() => go(TOTAL)}
            onDot={(n) => go(n)}
          />
        ) : (
          <SignUp mode={mode} onBack={() => go(TOTAL - 1)} onToggleMode={() => go(TOTAL, mode === "signin" ? "" : "&mode=signin")} />
        )}
      </div>
      <style>{`
        .ob-in-fwd{animation:ob-in-fwd .7s cubic-bezier(.22,.8,.3,1)}
        .ob-in-back{animation:ob-in-back .7s cubic-bezier(.22,.8,.3,1)}
        @keyframes ob-in-fwd{from{opacity:0;transform:translateX(40px) scale(.985)}to{opacity:1;transform:none}}
        @keyframes ob-in-back{from{opacity:0;transform:translateX(-40px) scale(.985)}to{opacity:1;transform:none}}
      `}</style>
    </div>
  );
}
