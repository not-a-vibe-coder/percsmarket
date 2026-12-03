import { LogoMark } from "@/components/brand/Logo";
import { PixelIcon } from "@/components/pixel/PixelIcon";
import type { PixelIconName } from "@/components/pixel/icons";

/**
 * Portrait leg card (3:4) for the parlay fan and wheel: category flood,
 * pixel glyph, the market and the side taken. Sized by its container; all
 * type is in container-query units so it scales with the card.
 */
export function LegCard({
  flood,
  accent,
  icon,
  category,
  title,
  side,
  price,
}: {
  flood: string;
  accent: string;
  icon: PixelIconName;
  category: string;
  title: string;
  side: "YES" | "NO";
  price: string;
}) {
  return (
    <div
      className="relative size-full overflow-hidden text-white [container-type:inline-size]"
      style={{
        background: `radial-gradient(90% 60% at 30% 20%, ${accent}55, transparent 60%), radial-gradient(80% 70% at 80% 100%, rgba(0,0,0,.35), transparent 70%), ${flood}`,
      }}
    >
      {/* cqw resolves against the nearest container *ancestor*, so the padding lives on this child */}
      <div className="flex size-full flex-col" style={{ padding: "9cqw" }}>
      <div className="flex items-center justify-between font-mono tracking-[0.12em] uppercase opacity-80" style={{ fontSize: "6.5cqw" }}>
        <span>{category}</span>
        <LogoMark size="1.3em" />
      </div>
      <div className="grid flex-1 place-items-center">
        <PixelIcon name={icon} size="46cqw" style={{ filter: "drop-shadow(0 3cqw 4cqw rgba(0,0,0,.3))" }} />
      </div>
      <div className="font-display leading-[1.02] font-semibold tracking-[-0.03em]" style={{ fontSize: "11.5cqw" }}>
        {title}
      </div>
      <div className="mt-[5cqw] flex items-center justify-between border-t border-dashed border-white/40 pt-[5cqw] font-mono" style={{ fontSize: "7cqw" }}>
        <span className={`rounded-full px-[3cqw] font-bold text-ink ${side === "YES" ? "bg-[#4ade80]" : "bg-[#fb7185]"}`}>{side}</span>
        <span className="font-bold">{price}</span>
      </div>
      </div>
    </div>
  );
}
