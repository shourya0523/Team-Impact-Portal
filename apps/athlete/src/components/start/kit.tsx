import type { ReactNode } from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import { alpha, colors, layout, radius, spacing } from '@team-impact/ui-tokens';
import { AccentTitle } from '@/components/stage';
import { Icon, Logo, makeStyles, Text, useStage, useTheme, type IconName } from '@/ui';

/**
 * The "Get started" flow's pieces (mock-up kit: `step`, `prog`, `brandrow`, `longbtn`). The frame,
 * the logo top bar, crests and status notes are the foundation's (`Screen flush`, `TopBar logo`,
 * `RingAvatar`, `StatusNote`).
 */

/** The navy brand ground (signed-out and milestone screens) or the black stage. */
export type Ground = 'stage' | 'navy';

/** Text colours that read on the ground: the pale accent and the soft secondary on navy. */
export function useTone(ground: Ground = 'stage') {
  const theme = useTheme();
  const stage = useStage();
  const navy = ground === 'navy' && theme.name === 'dark';
  return {
    accent: navy ? theme.stage.announceAccent : stage.accent,
    muted: navy ? theme.stage.announceMuted : theme.text.secondary,
  };
}

/** A quiet text action for the bar's right side ("Scan QR instead"). */
export function BarAction({
  icon,
  label,
  onPress,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
}) {
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.barAction, pressed && styles.pressed]}
    >
      <Icon name={icon} size={20} />
      <Text variant="small" weight="semibold">
        {label}
      </Text>
    </Pressable>
  );
}

/** Horizontal padding, the mock-up's `col`. */
export function Col({
  children,
  gap = 'snug',
  style,
}: {
  children: ReactNode;
  gap?: keyof typeof spacing;
  style?: StyleProp<ViewStyle>;
}) {
  const styles = useStyles();
  return <View style={[styles.col, { gap: spacing[gap] }, style]}>{children}</View>;
}

const BAR = 4;

/** The step bars (mock-up `prog`): lit in the accent up to this step. */
export function StepBars({
  step,
  total,
  ground = 'stage',
}: {
  step: number;
  total: number;
  ground?: Ground;
}) {
  const styles = useStyles();
  const theme = useTheme();
  const tone = useTone(ground);
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={`Step ${step} of ${total}`}
      accessibilityValue={{ min: 1, max: total, now: step }}
      style={styles.bars}
    >
      {Array.from({ length: total }, (_, i) => (
        <View
          key={i}
          style={[styles.bar, { backgroundColor: i < step ? tone.accent : theme.stage.ring }]}
        />
      ))}
    </View>
  );
}

/** "CREATE AN ACCOUNT · 2 OF 3" over the step bars (mock-up `step`). */
export function StepHead({ label, step, total }: { label?: string; step: number; total: number }) {
  const styles = useStyles();
  const stage = useStage();
  return (
    <View style={styles.stepHead}>
      <Text variant="eyebrow" style={{ color: stage.accent }}>
        {label ? `${label} · ${step} of ${total}` : `Step ${step} of ${total}`}
      </Text>
      <StepBars step={step} total={total} />
    </View>
  );
}

/**
 * The screen's one display title, with the accent on a run of words ("Find your *team*",
 * "Scan a team *QR code*"). `accent` is matched case-insensitively.
 */
export function FlowTitle({
  text,
  accent,
  eyebrow,
  size = 'xl',
  ground = 'stage',
  center,
}: {
  text: string;
  accent?: string;
  eyebrow?: string;
  size?: 'xxl' | 'xl' | 'lg' | 'sm';
  ground?: Ground;
  center?: boolean;
}) {
  const styles = useStyles();
  const tone = useTone(ground);
  return (
    <View style={[styles.title, center && styles.titleCenter]}>
      {eyebrow && (
        <Text variant="eyebrow" style={[{ color: tone.accent }, center && styles.center]}>
          {eyebrow}
        </Text>
      )}
      <AccentTitle title={text} accent={accent} size={size} color={tone.accent} center={center} />
    </View>
  );
}

/** The section title inside a form (mock-up `h2`): "What's your *class?*". */
export const FlowSubtitle = (props: { text: string; accent?: string }) => (
  <FlowTitle {...props} size="sm" />
);

/** Logo and "TEAM IMPACT" stacked in the display face (mock-up `brandrow`), for the navy ground. */
export function BrandRow({ big }: { big?: boolean }) {
  const styles = useStyles();
  const theme = useTheme();
  return (
    <View style={styles.brandRow}>
      <Logo size={big ? 'md' : 'sm'} variant={theme.name === 'dark' ? 'dark' : 'light'} />
      <Text variant="display" size={big ? 'md' : 'sm'} accessibilityRole="header">
        {'Team\nImpact'}
      </Text>
    </View>
  );
}

/** A round red badge with a glyph (Under 13, Request sent): a lit top edge and a drop shadow. */
export function Badge({ icon, size }: { icon: IconName; size: number }) {
  const styles = useStyles();
  return (
    <View aria-hidden style={[styles.badge, { width: size, height: size, borderRadius: size / 2 }]}>
      <Icon name={icon} size={size / 2} color={colors.white} strokeWidth={size > 96 ? 1.6 : 3} />
    </View>
  );
}

/** A glass pill for a label too long for the display face (mock-up `longbtn`). */
export function LongButton({
  label,
  icon,
  onPress,
}: {
  label: string;
  icon?: IconName;
  onPress: () => void;
}) {
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.long, pressed && styles.pressed]}
    >
      {icon && <Icon name={icon} size={20} strokeWidth={2.2} />}
      <Text variant="label" weight="semibold" style={styles.longLabel}>
        {label}
      </Text>
    </Pressable>
  );
}

/** Two controls side by side (first and last name). */
export function Half({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return <View style={styles.half}>{children}</View>;
}

const useStyles = makeStyles((t) => ({
  barAction: {
    minHeight: layout.minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.tight,
    paddingHorizontal: spacing.sm,
  },
  pressed: { opacity: 0.8 },
  col: { paddingHorizontal: spacing.md },
  stepHead: {
    gap: spacing.snug,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md + spacing.xs,
  },
  bars: { flexDirection: 'row', gap: spacing.tight },
  bar: { flex: 1, height: BAR, borderRadius: BAR / 2 },
  title: { paddingHorizontal: spacing.md, gap: spacing['2xs'] },
  titleCenter: { alignItems: 'center', paddingHorizontal: spacing.lg },
  center: { textAlign: 'center' },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.snug },
  badge: {
    backgroundColor: colors.action,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: [
      { offsetX: 0, offsetY: 1, blurRadius: 0, color: alpha(colors.white, 0.5), inset: true },
      { offsetX: 0, offsetY: spacing.snug, blurRadius: spacing.xl, color: t.shadow.card },
    ],
  },
  long: {
    minHeight: layout.buttonHeight.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.tight,
    paddingHorizontal: spacing.md + spacing['2xs'],
    borderRadius: radius.control,
    backgroundColor: t.glass.light.top,
    borderWidth: 1,
    borderColor: t.stage.panelEdge,
  },
  longLabel: { textAlign: 'center', flexShrink: 1 },
  half: { flexDirection: 'row', gap: spacing.sm + spacing['2xs'] },
}));
