import { View } from 'react-native';
import Svg, { Circle, Path, Polygon } from 'react-native-svg';
import { iconGrid, icons, iconStroke, type IconName } from '@team-impact/ui-tokens';
import { useTheme } from './theme';

export type { IconName };

/**
 * One icon from the shared "Varsity Cut" pack (the same shapes the portal draws). Decorative: the
 * button or text next to an icon carries its meaning.
 */
export function Icon({
  name,
  size = 24,
  color,
  strokeWidth = iconStroke,
  filled,
}: {
  name: IconName;
  size?: number;
  /** Defaults to the theme's primary text colour. */
  color?: string;
  strokeWidth?: number;
  /** Fill every shape with the icon colour (a rallied heart). */
  filled?: boolean;
}) {
  const theme = useTheme();
  const ink = color ?? theme.text.primary;
  return (
    <View aria-hidden style={{ pointerEvents: 'none' }}>
      <Svg
        width={size}
        height={size}
        viewBox={`0 0 ${iconGrid} ${iconGrid}`}
        fill="none"
        stroke={ink}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {icons[name].map((s, i) => {
          const paint = {
            fill: filled || ('fill' in s && s.fill) ? ink : undefined,
            stroke: 'noStroke' in s && s.noStroke ? 'none' : undefined,
            strokeWidth: 'strokeWidth' in s ? s.strokeWidth : undefined,
          };
          if ('d' in s) return <Path key={i} d={s.d} {...paint} />;
          if ('c' in s) return <Circle key={i} cx={s.c[0]} cy={s.c[1]} r={s.c[2]} {...paint} />;
          return <Polygon key={i} points={s.points} {...paint} />;
        })}
      </Svg>
    </View>
  );
}
