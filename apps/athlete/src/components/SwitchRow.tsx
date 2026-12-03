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
}: {
  label: string;
  detail?: string;
  /** A short warning badge beside the label, e.g. "Check" on a low-confidence resume field. */
  flag?: string;
  value: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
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
      style={[styles.row, disabled && styles.disabled]}
    >
      <View style={styles.text}>
        <View style={styles.label}>
          <Text weight="semibold">{label}</Text>
          {flag && <Pill tone="attention" label={flag} />}
        </View>
        {detail && (
          <Text variant="small" color="secondary">
            {detail}
          </Text>
        )}
      </View>
      <Switch on={value} />
    </Pressable>
  );
}

const useStyles = makeStyles(() => ({
  row: {
    minHeight: layout.minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  text: { flex: 1, gap: spacing.xs },
  label: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
  // Disabled controls are exempt from contrast rules; dimming marks them inactive.
  disabled: { opacity: 0.5 },
}));
