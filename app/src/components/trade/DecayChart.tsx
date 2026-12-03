"use client";

import { useMemo } from "react";
import { DEFAULT_PARAMS, PRICE_SCALE, decayPhase, leverageCap, sampleCapCurve, toNumber, type DecayParams } from "@percsmarket/sdk";

const HOUR = 3600n;

export interface DecayChartProps {
  /** Seconds until expiry right now. */
  tau: bigint;
  /** Left edge of the chart, seconds before expiry. */
  horizon?: bigint;
  params?: DecayParams;
  /** Accent colour for the curve. */
  accent?: string;
  className?: string;
  compact?: boolean;
}

const fmtHours = (s: bigint) => {
  const h = Number(s / HOUR);
  return h >= 48 ? `${Math.round(h / 24)}d` : `${h}h`;
};

/**
 * Leverage cap over time (BACKEND.md §7.1), with a live "now" marker.
 * Every point comes from @percsmarket/sdk; this component only draws.
 */
export function DecayChart({ tau, horizon, params = DEFAULT_PARAMS, accent = "#ec4899", className = "", compact }: DecayChartProps) {
  const H = horizon ?? params.tauCut + params.tauRamp + 24n * HOUR;
  const W = 600;
  const Ht = compact ? 180 : 220;
  const pad = { l: 34, r: 12, t: 16, b: 26 };
  const lMax = toNumber(params.lMax * PRICE_SCALE);

  const { path, area } = useMemo(() => {
    const pts = sampleCapCurve(H, 121, params).map(([t, cap]) => [x(t), y(cap)] as const);
    const d = pts.map(([px, py], i) => `${i ? "L" : "M"}${px.toFixed(1)},${py.toFixed(1)}`).join("");
    return { path: d, area: `${d}L${x(0n)},${Ht - pad.b}L${x(H)},${Ht - pad.b}Z` };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [H, params, Ht]);

  function x(t: bigint) {
    return pad.l + (1 - Number(t) / Number(H)) * (W - pad.l - pad.r);
  }
  function y(cap: bigint) {
    const v = toNumber(cap);
    return pad.t + (1 - (v - 1) / (lMax - 1)) * (Ht - pad.t - pad.b);
  }

  const clampedTau = tau < 0n ? 0n : tau > H ? H : tau;
  const cap = leverageCap(clampedTau, params);
  const phase = decayPhase(tau, params);
  const nx = x(clampedTau);
  const ny = y(cap);
  const rampX = x(params.tauCut + params.tauRamp);
  const cutX = x(params.tauCut);

  return (
    <figure className={`relative ${className}`}>
      <svg viewBox={`0 0 ${W} ${Ht}`} className="block w-full" role="img" aria-label={`Leverage cap ${toNumber(cap).toFixed(2)}x now`}>
        <defs>
          <linearGradient id="decay-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={accent} stopOpacity=".35" />
            <stop offset="1" stopColor={accent} stopOpacity="0" />
          </linearGradient>
        </defs>
        {/* ramp + cutoff bands */}
        <rect x={rampX} y={pad.t} width={cutX - rampX} height={Ht - pad.t - pad.b} fill="rgba(255,255,255,.04)" />
        <rect x={cutX} y={pad.t} width={x(0n) - cutX} height={Ht - pad.t - pad.b} fill="rgba(251,113,133,.09)" />
        {[1, lMax / 2, lMax].map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={W - pad.r} y1={y(BigInt(Math.round(v * 1e6)))} y2={y(BigInt(Math.round(v * 1e6)))} stroke="rgba(255,255,255,.08)" />
            <text x={pad.l - 6} y={y(BigInt(Math.round(v * 1e6))) + 4} textAnchor="end" className="fill-white/45 font-mono text-[10px]">
              {v}x
            </text>
          </g>
        ))}
        <path d={area} fill="url(#decay-fill)" />
        <path d={path} fill="none" stroke={accent} strokeWidth="2.2" strokeLinejoin="round" />
        <text x={rampX + 4} y={Ht - 8} className="fill-white/45 font-mono text-[10px]">
          ramp −{fmtHours(params.tauCut + params.tauRamp)}
        </text>
        <text x={cutX + 4} y={Ht - 8} className="fill-[#fb7185]/80 font-mono text-[10px]">
          1x
        </text>
        {/* now */}
        <line x1={nx} x2={nx} y1={pad.t} y2={Ht - pad.b} stroke="rgba(255,255,255,.35)" strokeDasharray="3 4" />
        <circle cx={nx} cy={ny} r="10" fill={accent} opacity=".25" className="animate-ping [transform-box:fill-box] [transform-origin:center]" />
        <circle cx={nx} cy={ny} r="4.5" fill="#fff" stroke={accent} strokeWidth="2" />
      </svg>
      <figcaption className="mt-2 flex items-baseline justify-between gap-3 text-[12px] text-white/65">
        <span>
          Cap now <span className="num text-[15px] font-bold text-white">{toNumber(cap).toFixed(2)}x</span>
        </span>
        <span className="num">
          {phase === "cutoff" || phase === "expired"
            ? `Leverage cap is 1x within ${fmtHours(params.tauCut)} of expiry`
            : phase === "ramp"
              ? `Decaying · ${fmtHours(tau)} left`
              : `Full ${lMax}x · ${fmtHours(tau)} left`}
        </span>
      </figcaption>
    </figure>
  );
}
