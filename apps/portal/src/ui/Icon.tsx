import { iconGrid, icons, iconStroke, type IconName } from '@team-impact/ui-tokens';

export type { IconName };

/** One icon from the shared "Varsity Cut" pack. Decorative: the control beside it carries the name. */
export function Icon({
  name,
  size = 16,
  strokeWidth = iconStroke,
}: {
  name: IconName;
  size?: number;
  strokeWidth?: number;
}) {
  return (
    <svg
      aria-hidden="true"
      className="ti-icon"
      width={size}
      height={size}
      viewBox={`0 0 ${iconGrid} ${iconGrid}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {icons[name].map((s, i) => {
        const paint = {
          fill: 'fill' in s && s.fill ? 'currentColor' : undefined,
          stroke: 'noStroke' in s && s.noStroke ? 'none' : undefined,
          strokeWidth: 'strokeWidth' in s ? s.strokeWidth : undefined,
        };
        if ('d' in s) return <path key={i} d={s.d} {...paint} />;
        if ('c' in s) return <circle key={i} cx={s.c[0]} cy={s.c[1]} r={s.c[2]} {...paint} />;
        return <polygon key={i} points={s.points} {...paint} />;
      })}
    </svg>
  );
}
