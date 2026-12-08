"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { CATEGORIES } from "@/content/categories";
import { FEATURED, marketById } from "@/content/previewMarkets";
import { prefersReducedMotion } from "@/lib/useReducedMotion";
import { ensureCoinFonts } from "./coinFaces";
import { buildSkin, createCoin, disposeSkin, type Coin, type CoinSkin } from "./coinMesh";

export type OrbVariant = "coin" | "stack" | "emblem";

const cents = (p: number) => `${Math.round(p / 10_000)}¢`;

function skinFor(i: number, aniso: number) {
  const c = CATEGORIES[i % CATEGORIES.length]!;
  const m = marketById(FEATURED[c.id]);
  return buildSkin(
    { title: m.short, flood: c.flood, deep: c.deep, accent: c.accent, yesPrice: cents(m.yes), noPrice: cents(1_000_000 - m.yes) },
    aniso,
  );
}

/**
 * A small self-contained WebGL scene for round 3D illustrations:
 *   coin   — one YES/NO coin turning slowly
 *   stack  — three coins from different markets, breathing apart (collateral)
 *   emblem — a large coin with a slow tilt, for the sign-up card
 * The canvas is transparent; wrap it in whatever round frame you like.
 */
export function OrbScene({ variant, className = "", startSkin = 0 }: { variant: OrbVariant; className?: string; startSkin?: number }) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current!;
    const reduced = prefersReducedMotion();
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.domElement.style.cssText = "display:block;width:100%;height:100%";
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    scene.add(new THREE.AmbientLight(0xffffff, 0.6));
    const key = new THREE.DirectionalLight(0xffffff, 1.2);
    key.position.set(-1, 1.4, 2);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xffffff, 0.8);
    rim.position.set(1.5, -0.6, -1);
    scene.add(rim);

    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    camera.position.set(0, 0, variant === "stack" ? 3.6 : 3);

    const count = variant === "stack" ? 3 : 1;
    const coins: Coin[] = Array.from({ length: count }, () => createCoin(96));
    coins.forEach((c) => {
      c.setOpacity(0);
      scene.add(c.group);
    });

    let skins: CoinSkin[] = [];
    let disposed = false;
    ensureCoinFonts().then(() => {
      if (disposed) return;
      const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      skins = coins.map((_, i) => skinFor(startSkin + i, aniso));
      coins.forEach((c, i) => {
        c.setSkin(skins[i]!);
        c.setOpacity(1);
      });
    });

    const resize = () => {
      const w = host.clientWidth || 1;
      const h = host.clientHeight || 1;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    resize();

    let raf = 0;
    const t0 = performance.now();
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const t = reduced ? 0.6 : (now - t0) / 1000;
      if (variant === "coin") {
        const g = coins[0]!.group;
        g.rotation.set(0.25 + Math.sin(t * 0.8) * 0.08, t * 0.9, -0.12);
        g.position.y = Math.sin(t * 1.3) * 0.04;
      } else if (variant === "stack") {
        coins.forEach((c, i) => {
          const breathe = 0.16 + (reduced ? 0 : Math.sin(t * 1.2) * 0.05);
          c.group.rotation.set(1.15, 0, t * 0.35 + i * 0.9);
          c.group.position.set(Math.sin(t * 0.7 + i) * 0.04, (i - 1) * -breathe - 0.05, i * 0.02);
          c.group.scale.setScalar(0.92);
        });
      } else {
        const g = coins[0]!.group;
        g.rotation.set(0.18 + Math.sin(t * 0.5) * 0.12, Math.sin(t * 0.4) * 0.6, -0.08);
        g.scale.setScalar(1.12);
      }
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      skins.forEach(disposeSkin);
      coins.forEach((c) => c.dispose());
      env.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [variant, startSkin]);

  return <div ref={hostRef} aria-hidden className={className} />;
}

/** Round frame for an OrbScene: glass disc, inner glow and a soft ring. */
export function Orb({ variant, size = "min(68vw, 320px)", glow = "#8b5cf6", startSkin }: { variant: OrbVariant; size?: string; glow?: string; startSkin?: number }) {
  return (
    <div
      className="relative shrink-0 overflow-hidden rounded-full"
      style={{
        width: size,
        height: size,
        background: `radial-gradient(circle at 50% 38%, ${glow}66, transparent 62%), radial-gradient(circle at 50% 100%, rgba(255,255,255,.08), transparent 60%), rgba(255,255,255,.04)`,
        boxShadow: "inset 0 1px 0 rgba(255,255,255,.35), inset 0 0 0 0.5px rgba(255,255,255,.2), inset 0 -30px 60px -20px rgba(0,0,0,.5), 0 30px 80px -30px rgba(0,0,0,.6)",
      }}
    >
      <OrbScene variant={variant} startSkin={startSkin} className="absolute inset-0" />
      <span aria-hidden className="pointer-events-none absolute inset-[6%] rounded-full border border-white/10" />
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 rounded-full"
        style={{ background: "linear-gradient(160deg, rgba(255,255,255,.22), transparent 38%)" }}
      />
    </div>
  );
}
