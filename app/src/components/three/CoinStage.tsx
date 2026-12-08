"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { CATEGORIES } from "@/content/categories";
import { FEATURED, marketById } from "@/content/previewMarkets";
import { clamp, easeInOutCubic } from "@/lib/math";
import { prefersReducedMotion } from "@/lib/useReducedMotion";
import { ensureCoinFonts } from "./coinFaces";
import { buildSkin, createCoin, disposeSkin, fitPixelCamera, lerpPose, placeCoin, type CoinSkin, type ScreenPose } from "./coinMesh";
import { coinStore } from "./coinStore";

const cents = (p: number) => `${Math.round(p / 10_000)}¢`;

function rectPose(el: Element | null, extra: Partial<ScreenPose>): ScreenPose | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (r.width === 0) return null;
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, size: r.width, rz: 0, ry: 0, rx: 0, z: 0, opacity: 1, ...extra };
}

/**
 * The travelling coin. Its pose is blended between three DOM anchors:
 *   hero  → [data-coin-anchor="hero"]
 *   how   → [data-coin-anchor="how"]   (inside the pinned steps section)
 *   card  → [data-coin-anchor="card-<category>"] in the markets grid
 * so it lifts out of the hero, flips through the steps and lands on its card.
 */
export function CoinStage() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const reduced = prefersReducedMotion();
    const mobile = window.innerWidth < 820;

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, mobile ? 1.25 : 1.5));

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    scene.add(new THREE.AmbientLight(0xffffff, 0.55));
    const key = new THREE.DirectionalLight(0xffffff, 1.15);
    key.position.set(-0.6, 0.9, 1.4);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xffffff, 0.9);
    rim.position.set(1.2, -0.4, -0.8);
    scene.add(rim);

    const camera = new THREE.PerspectiveCamera();
    const coin = createCoin(mobile ? 96 : 128);
    coin.setOpacity(0);
    scene.add(coin.group);

    let vw = 0, vh = 0;
    const resize = () => {
      vw = window.innerWidth;
      vh = window.innerHeight;
      renderer.setSize(vw, vh, false);
      canvas.style.height = `${vh}px`;
      fitPixelCamera(camera, vw, vh);
    };
    resize();
    window.addEventListener("resize", resize);

    let skins: CoinSkin[] = [];
    let appliedSkin = -1;
    let disposed = false;
    ensureCoinFonts().then(() => {
      if (disposed) return;
      const aniso = renderer.capabilities.getMaxAnisotropy();
      skins = CATEGORIES.map((c) => {
        const m = marketById(FEATURED[c.id]);
        return buildSkin(
          { title: m.short, flood: c.flood, deep: c.deep, accent: c.accent, yesPrice: cents(m.yes), noPrice: cents(1_000_000 - m.yes) },
          Math.min(8, aniso),
        );
      });
    });

    let raf = 0;
    const t0 = performance.now();
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const t = (now - t0) / 1000;

      if (skins.length && appliedSkin !== coinStore.skin) {
        coin.setSkin(skins[coinStore.skin]!);
        appliedSkin = coinStore.skin;
      }

      const idle = reduced ? 0 : Math.sin(t * 1.4);
      const heroEl = document.querySelector('[data-coin-anchor="hero"]');
      const howEl = document.querySelector('[data-coin-anchor="how"]');
      const cat = CATEGORIES[coinStore.skin]!.id;
      const cardEl = document.querySelector(`[data-coin-anchor="card-${cat}"]`);

      const A = rectPose(heroEl, { ry: coinStore.heroSpin + idle * 14, rz: -6 + idle * 2, rx: 8, y: 0 });
      if (A && heroEl) A.y = heroEl.getBoundingClientRect().top + A.size / 2 + (reduced ? 0 : Math.sin(t * 1.1) * 6);
      let pose = A;

      const howSection = howEl?.closest("section");
      const B = rectPose(howEl, { ry: coinStore.howFlip + coinStore.stormSpin, rz: 10, rx: 0 });
      if (pose && B && howSection) {
        B.y += reduced ? 0 : Math.sin(t * 2.4) * 6;
        const p1 = clamp(1 - howSection.getBoundingClientRect().top / vh);
        if (p1 > 0) pose = lerpPose(pose, B, easeInOutCubic(p1));

        const cardSection = cardEl?.closest("section");
        const turns = Math.round((coinStore.howFlip + coinStore.stormSpin) / 360) * 360;
        const C = rectPose(cardEl, { ry: turns + coinStore.tiltX * 16, rx: -coinStore.tiltY * 16, z: 30 });
        if (C && cardSection) {
          const p3 = clamp((vh - cardSection.getBoundingClientRect().top) / (0.7 * vh));
          if (p3 > 0) pose = lerpPose(B, C, easeInOutCubic(p3));
        }
      }

      if (!pose || !skins.length || !coinStore.visible) {
        coin.setOpacity(0);
      } else {
        placeCoin(coin, pose, vw, vh);
        coin.group.scale.x *= coinStore.squash[0];
        coin.group.scale.y *= coinStore.squash[1];
      }
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      skins.forEach(disposeSkin);
      coin.dispose();
      env.dispose();
      pmrem.dispose();
      renderer.dispose();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      className="pointer-events-none fixed inset-0 z-[3] h-screen w-screen"
    />
  );
}
