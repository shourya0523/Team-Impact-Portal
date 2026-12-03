import { View, type StyleProp, type ViewStyle } from 'react-native';
import { alpha, colors, layout, radius, spacing } from '@team-impact/ui-tokens';
import { makeStyles } from './theme';
import { Text } from './Text';

/**
 * The dot carries the meaning: `attention` (accent red) is something that needs you or a role that
 * leads (coach, staff), `good` is done (published), `warn` is waiting (held for review).
 */
export type PillTone = 'neutral' | 'attention' | 'good' | 'warn';

export type PillProps = {
  label: string;
  tone?: PillTone;
  /** On a filled colour or a photo: white lettering on a translucent tag, in both themes. */
  onFill?: boolean;
  /**
   * Capitals, as the card and profile mock-ups set statuses (PUBLISHED, ATHLETE). Off for the
   * sentence-case pills of the team and events screens ("Next up", "2 to approve") and for names
   * such as a file name.
   */
  caps?: boolean;
  /** Sits at the start of a column by default; a row can centre it (`alignSelf: 'center'`). */
  style?: StyleProp<ViewStyle>;
};

/** The one status style (mock-up `badge`): a small glass tag with a dot. */
export function Pill({ label, tone = 'neutral', onFill, caps = true, style }: PillProps) {
  const styles = useStyles();
  return (
    <View style={[styles.base, onFill && styles.onFill, style]}>
      <View style={[styles.dot, styles[tone], onFill && tone === 'neutral' && styles.onFillDot]} />
      <Text
        variant="caption"
        weight="semibold"
        color={onFill ? 'onFill' : 'ink'}
        style={caps && styles.caps}
      >
        {label}
      </Text>
    </View>
  );
}

const DOT = 7;

const useStyles = makeStyles((t) => ({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.tight,
    alignSelf: 'flex-start',
    minHeight: layout.pill.status + spacing['2xs'],
    borderRadius: radius.tag,
    paddingLeft: spacing.sm,
    paddingRight: spacing.snug - 1,
    backgroundColor: t.glass.light.top,
    boxShadow: [
      { offsetX: 0, offsetY: 1, blurRadius: 0, color: t.stage.panelHighlight, inset: true },
    ],
  },
  caps: { textTransform: 'uppercase' },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2 },
  neutral: { backgroundColor: t.text.muted },
  attention: { backgroundColor: t.stage.accent },
  good: { backgroundColor: t.stage.good },
  warn: { backgroundColor: t.stage.warn },
  onFill: { backgroundColor: alpha(colors.black, 0.35) },
  onFillDot: { backgroundColor: colors.white },
}));
