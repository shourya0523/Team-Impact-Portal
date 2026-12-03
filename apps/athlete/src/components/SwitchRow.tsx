import { Pressable, View } from 'react-native';
import { layout, spacing } from '@team-impact/ui-tokens';
import { Pill, Switch, Text, makeStyles } from '@/ui';

/**
 * A labelled on/off switch row, like the community page's "Recruiters can find me" switch. The
 * whole row is the control (one target, no nested buttons).
 */
export function SwitchRow({
  label,
  detail,
  value,
  onChange,
  disabled,
  flag,
  bleed,
}: {
  label: string;
  detail?: string;
  /** A short warning badge beside the label, e.g. "Check" on a low-confidence resume field. */
  flag?: string;
  value: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  /**
   * A full-width settings row (mock-up `toggle`): edge to edge with a hairline above it, the label
   * at 17. Without it the row sits inside a card, as on the resume review.
   */
  bleed?: boolean;
}) {
  const styles = useStyles();
  return (
    <Pressable
      onPress={() => onChange(!value)}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityLabel={flag ? `${label}, ${flag}` : label}
      accessibilityHint={detail}
      accessibilityState={{ checked: value, disabled: !!disabled }}
      style={[styles.row, bleed && styles.bleed, disabled && styles.disabled]}
    >
      <View style={styles.text}>
        <View style={styles.label}>
          <Text variant={bleed ? 'lead' : 'body'} weight="semibold">
            {label}
          </Text>
          {flag && <Pill tone="attention" label={flag} />}
        </View>
        {detail && (
          <Text variant="small" color={bleed ? 'muted' : 'secondary'}>
            {detail}
          </Text>
        )}
      </View>
      <Switch on={value} />
    </Pressable>
  );
}

const useStyles = makeStyles((t) => ({
  row: {
    minHeight: layout.minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  bleed: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.snug + spacing['2xs'],
    borderTopWidth: 1,
    borderTopColor: t.hairline,
  },
  text: { flex: 1, gap: spacing.xs },
  label: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
  // Disabled controls are exempt from contrast rules; dimming marks them inactive.
  disabled: { opacity: 0.5 },
}));
