"use client";

/**
 * The margin account as layered glass bars (CLAUDE.md §5): one bar per
 * collateral source, width ∝ market value, with the haircut drawn as a frosted
 * segment at the end of each bar. Below it, equity against the IM and MM lines.
 */
import { PRICE_SCALE, toNumber, type AccountHealth, type HealthState } from "@percsmarket/sdk";
import { pct, usd } from "@/lib/format";
import type { CollateralLayer } from "./useHealth";

const STATE = {
  healthy: { label: "Healthy", cls: "text-yes" },
  "over-levered": { label: "Over-levered — top up or reduce", cls: "text-amber" },
  liquidatable: { label: "Liquidatable", cls: "text-no" },
} as const;

export function CollateralStack({ layers, health, state }: { layers: CollateralLayer[]; health: AccountHealth; state: HealthState }) {
  const maxRaw = layers.reduce((m, l) => (l.raw > m ? l.raw : m), 1n);
  const scaleMax = [health.equity, health.imReq, health.mmReq, health.collateral].reduce((m, v) => (v > m ? v : m), 1n);
  const at = (v: bigint) => `${Math.max(0, Math.min(100, (Number(v) / Number(scaleMax)) * 100))}%`;

  return (
    <div>
      <ul className="space-y-2.5">
        {layers.map((l, i) => {
          const width = Math.max(4, (Number(l.raw) / Number(maxRaw)) * 100);
          const frost = l.raw > 0n ? toNumber(l.haircut) * 100 : 0;
          return (
            <li key={l.key} className="cs-layer" style={{ zIndex: layers.length - i }}>
              <div className="mb-1 flex items-baseline justify-between gap-3 text-[12px]">
                <span className="min-w-0 truncate text-white/75">
                  {l.side && <b className={l.side === "yes" ? "text-yes" : "text-no"}>{l.side.toUpperCase()} </b>}
                  {l.label}
                </span>
                <span className="num shrink-0 text-white/60">
                  {usd(l.counted)}
                  {l.haircut > 0n && <span className="text-white/40"> of {usd(l.raw)} · −{pct(l.haircut)}</span>}
                </span>
              </div>
              <div className="relative h-7 overflow-hidden rounded-[10px] bg-white/[.04]">
                <div
                  className="absolute inset-y-0 left-0 overflow-hidden rounded-[10px] border border-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,.35)] transition-[width] duration-700"
                  style={{ width: `${width}%`, background: `linear-gradient(90deg, ${l.accent}cc, ${l.accent}66)` }}
                >
                  {frost > 0 && (
                    <div
                      className="absolute inset-y-0 right-0 border-l border-white/40 bg-white/25 backdrop-blur-[6px]"
                      style={{ width: `${frost}%`, backgroundImage: "repeating-linear-gradient(135deg, rgba(255,255,255,.18) 0 4px, transparent 4px 8px)" }}
                      title={`Haircut ${pct(l.haircut)}`}
                    />
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      <div className="mt-6">
        <div className="mb-1 flex items-baseline justify-between text-[12px]">
          <span className="text-white/60">Equity vs margin requirements</span>
          <span className={`font-semibold ${STATE[state].cls}`}>{STATE[state].label}</span>
        </div>
        <div className="relative h-3 rounded-full bg-white/8">
          <div className={`absolute inset-y-0 left-0 rounded-full ${state === "healthy" ? "bg-yes" : state === "over-levered" ? "bg-amber" : "bg-no"}`} style={{ width: at(health.equity) }} />
          {health.mmReq > 0n && <span className="absolute -inset-y-1 w-0.5 bg-no" style={{ left: at(health.mmReq) }} title="Maintenance margin" />}
          {health.imReq > 0n && <span className="absolute -inset-y-1 w-0.5 bg-white" style={{ left: at(health.imReq) }} title="Initial margin" />}
        </div>
        <div className="num mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[12px] text-white/55">
          <span>Equity {usd(health.equity)}</span>
          <span>IM {usd(health.imReq)}</span>
          <span>MM {usd(health.mmReq)}</span>
          {health.imReq > 0n && <span>Usage {pct((health.imReq * PRICE_SCALE) / (health.equity > 0n ? health.equity : 1n))}</span>}
        </div>
      </div>
    </div>
  );
}
