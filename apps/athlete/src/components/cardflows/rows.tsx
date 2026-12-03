import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { layout, radius, spacing } from '@team-impact/ui-tokens';
import { Icon, makeStyles, panel, Pill, Switch, Text, useTheme, type IconName } from '@/ui';

/**
 * Rows for the card flows, drawn like the mock-ups' `toggle` and `row`: full width, a hairline on
 * top, the title over its value. No blur in rows.
 */

/**
 * One field the resume reader found, with its accept switch (mock-up `toggle` in CardReview). The
 * whole row is the control. The value is plain text: extracted text is untrusted, so it is never
 * rendered as markup or a link.
 */
export function AcceptRow({
  label,
  value,
  flag,
  on,
  onChange,
}: {
  label: string;
  value?: string;
  /** "Check": the reader is less sure of this one. */
  flag?: string;
  on: boolean;
  onChange: (next: boolean) => void;
}) {
  const styles = useStyles();
  return (
    <Pressable
      onPress={() => onChange(!on)}
      accessibilityRole="switch"
      accessibilityLabel={flag ? `${label}, ${flag}` : label}
      accessibilityHint={value}
      accessibilityState={{ checked: on }}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={styles.text}>
        <Text variant="lead" weight="semibold">
          {label}
        </Text>
        {(value || flag) && (
          <View style={styles.valueLine}>
            {value ? <Text style={styles.value}>{value}</Text> : null}
            {flag && <Pill tone="warn" label={flag} />}
          </View>
        )}
      </View>
      <Switch on={on} />
    </Pressable>
  );
}

/** A plain row: something on the left, a title over a muted line, something on the right. */
export function InfoRow({
  left,
  title,
  sub,
  right,
  top = true,
}: {
  left?: ReactNode;
  title: string;
  sub?: string;
  right?: ReactNode;
  top?: boolean;
}) {
  const styles = useStyles();
  return (
    <View style={[styles.row, !top && styles.noTop]}>
      {left}
      <View style={styles.text}>
        <Text variant="title" numberOfLines={1}>
          {title}
        </Text>
        {sub && (
          <Text color="secondary" numberOfLines={1}>
            {sub}
          </Text>
        )}
      </View>
      {right}
    </View>
  );
}

/**
 * A tall glass choice (mock-up `btn('…', 'surface', h=96)`): an icon and a display-face label, for
 * "Choose PDF" and "Choose photo".
 */
export function BigChoice({
  icon,
  label,
  onPress,
  disabled,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const styles = useStyles();
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [
        styles.choice,
        pressed && { backgroundColor: theme.tint.pressed },
        disabled && { opacity: theme.disabledOpacity },
      ]}
    >
      <Icon name={icon} size={20} />
      <Text variant="display" size="xs" numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const useStyles = makeStyles((t) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: layout.minTouchTarget + spacing.lg,
    paddingVertical: spacing.snug,
    paddingHorizontal: spacing.md,
    borderTopWidth: 1,
    borderTopColor: t.hairline,
  },
  noTop: { borderTopWidth: 0 },
  pressed: { backgroundColor: t.tint.pressed },
  text: { flex: 1, gap: spacing['2xs'] },
  valueLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.tight },
  value: { color: t.text.primary },
  choice: {
    ...panel(t),
    flex: 1,
    minHeight: layout.buttonHeight.md * 2 - spacing.sm,
    borderRadius: radius.box,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.snug,
    paddingHorizontal: spacing.sm,
  },
}));
