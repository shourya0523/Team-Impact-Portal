import { View } from 'react-native';
import { alpha, colors, layout, radius, spacing } from '@team-impact/ui-tokens';
import { makeStyles } from './theme';
import { Text } from './Text';

export type PillTone = 'neutral' | 'attention';

export type PillProps = {
  label: string;
  /** The dot carries the meaning: `attention` (red) is for something that needs you. */
  tone?: PillTone;
  /** On a filled colour or a photo: white lettering on a translucent tag, in both themes. */
  onFill?: boolean;
};

/** The one status style: a glass tag with a dot. */
export function Pill({ label, tone = 'neutral', onFill }: PillProps) {
  const styles = useStyles();
  return (
    <View style={[styles.base, tone === 'attention' && styles.attention, onFill && styles.onFill]}>
      <View
        style={[
          styles.dot,
          tone === 'attention' && styles.attentionDot,
          onFill && styles.onFillDot,
        ]}
      />
      <Text
        variant="caption"
        weight="semibold"
        color={onFill ? 'onFill' : tone === 'attention' ? 'attention' : 'ink'}
      >
        {label}
      </Text>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.tight,
    alignSelf: 'flex-start',
    minHeight: layout.pill.status,
    borderRadius: radius.tag,
    paddingHorizontal: spacing.sm,
    backgroundColor: t.pill.bg,
    borderWidth: 1,
    borderColor: t.pill.border,
  },
  attention: { backgroundColor: t.attention.tint, borderColor: t.attention.tintBorder },
  dot: {
    width: layout.dot,
    height: layout.dot,
    borderRadius: layout.dot / 2,
    backgroundColor: t.pill.dot,
  },
  attentionDot: { backgroundColor: t.attention.dot },
  onFill: { backgroundColor: alpha(colors.black, 0.35), borderColor: alpha(colors.white, 0.3) },
  onFillDot: { backgroundColor: colors.white },
}));
