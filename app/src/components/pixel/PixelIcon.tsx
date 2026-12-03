import { PIXEL_ICONS, PIXEL_PALETTE, type PixelIconName } from "./icons";

export function PixelIcon({
  name,
  size = 36,
  className = "",
  style,
}: {
  name: PixelIconName;
  size?: number | string;
  className?: string;
  style?: React.CSSProperties;
}) {
  const rows = PIXEL_ICONS[name];
  return (
    <svg
      viewBox="0 0 9 9"
      width={size}
      height={size}
      shapeRendering="crispEdges"
      className={className}
      style={style}
      aria-hidden
    >
      {rows.flatMap((row, y) =>
        [...row].map((ch, x) =>
          ch === "." ? null : <rect key={`${x}-${y}`} x={x} y={y} width={1.02} height={1.02} fill={PIXEL_PALETTE[ch]} />,
        ),
      )}
    </svg>
  );
}
