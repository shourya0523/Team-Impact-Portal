import { router, Stack } from 'expo-router';
import { useState, type ReactNode } from 'react';
import {
  Pressable,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, { useAnimatedScrollHandler } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { alpha, colors, layout, radius, spacing, type Theme } from '@team-impact/ui-tokens';
import {
  chrome,
  gradient,
  Icon,
  lightAt,
  LitEdge,
  Logo,
  makeStyles,
  StageLight,
  Text,
  useScrollLight,
  useStage,
  useTheme,
  type IconName,
} from '@/ui';

/**
 * The "Get started" flow's chrome (mock-up kit: `topbar(brand=True)`, `footer`, `step`, `prog`,
 * `brandrow`, `crest`, the navy ground). Every screen from Welcome to Signed is built from these,
 * on top of the foundation's stage light, glass and lit edges.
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

/** The navy ground: the brand gradient from the top, the stage light over it. */
const navyGround = (t: Theme) =>
  gradient(
    `linear-gradient(180deg, ${t.groundStops.top} 0%, ${t.groundStops.mid} 38%, ${t.groundStops.bottom} 68%)`,
  );

/** The pinned bar: back, the logo in the middle, an optional action on the right. */
export function FlowBar({ right, onBack }: { right?: ReactNode; onBack?: () => void }) {
  const styles = useStyles();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[chrome(theme, 'bar'), { paddingTop: insets.top }]}>
      <View style={styles.barRow}>
        <View pointerEvents="none" style={styles.barLogo}>
          <Logo size="xs" variant={theme.name === 'dark' ? 'dark' : 'light'} />
        </View>
        <Pressable
          onPress={onBack ?? (() => router.back())}
          accessibilityRole="button"
          accessibilityLabel="Back"
          hitSlop={spacing.xs}
          style={({ pressed }) => [styles.back, pressed && styles.pressed]}
        >
          <Icon name="back" size={26} strokeWidth={2.2} />
          <Text weight="semibold">Back</Text>
        </Pressable>
        {right}
      </View>
      <LitEdge />
    </View>
  );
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

/**
 * A flow screen: the ground and its light, a pinned bar, the scrolling content and a pinned glass
 * footer with the screen's actions (a scrim fades the content out under it). Scrolling drifts the
 * stage light like every other screen.
 */
export function FlowScreen({
  title,
  bar,
  footer,
  ground = 'stage',
  children,
  contentStyle,
}: {
  /** The page's name for the browser tab / accessibility. */
  title: string;
  bar?: ReactNode;
  footer?: ReactNode;
  ground?: Ground;
  children: ReactNode;
  contentStyle?: StyleProp<ViewStyle>;
}) {
  const styles = useStyles();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const light = useScrollLight();
  const onScroll = useAnimatedScrollHandler((e) => {
    light.value = lightAt(e.contentOffset.y);
  });
  const [top, setTop] = useState(0);
  const [bottom, setBottom] = useState(0);
  const measure = (set: (n: number) => void) => (e: LayoutChangeEvent) =>
    set(Math.round(e.nativeEvent.layout.height));
  const base = ground === 'navy' ? theme.groundStops.bottom : theme.ground;
  return (
    <View style={[styles.screen, ground === 'navy' ? navyGround(theme) : null]}>
      <Stack.Screen options={{ headerShown: false, title }} />
      <StageLight />
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: bar ? top : insets.top,
            paddingBottom: (footer ? bottom : insets.bottom) + spacing.lg,
          },
          contentStyle,
        ]}
      >
        {children}
      </Animated.ScrollView>
      {bar && (
        <View style={styles.pinTop} onLayout={measure(setTop)}>
          {bar}
        </View>
      )}
      {footer && (
        <View style={styles.pinBottom} pointerEvents="box-none" onLayout={measure(setBottom)}>
          <View
            pointerEvents="none"
            style={[
              styles.scrim,
              gradient(`linear-gradient(180deg, ${alpha(base, 0)} 0%, ${alpha(base, 0.9)} 100%)`),
            ]}
          />
          <View
            style={[
              styles.footer,
              chrome(theme, 'bar'),
              { paddingBottom: insets.bottom + spacing.lg },
            ]}
          >
            {footer}
          </View>
        </View>
      )}
    </View>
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
  const at = accent ? text.toLowerCase().indexOf(accent.toLowerCase()) : -1;
  const parts =
    at < 0
      ? [text]
      : [text.slice(0, at), text.slice(at, at + accent!.length), text.slice(at + accent!.length)];
  const align = center ? styles.center : null;
  return (
    <View style={[styles.title, center && styles.titleCenter]}>
      {eyebrow && (
        <Text variant="eyebrow" style={[{ color: tone.accent }, align]}>
          {eyebrow}
        </Text>
      )}
      <Text variant="display" size={size} style={align}>
        {parts.map((p, i) =>
          p ? (
            <Text
              key={i}
              variant="display"
              size={size}
              accessibilityRole="none"
              style={i === 1 ? { color: tone.accent } : null}
            >
              {p}
            </Text>
          ) : null,
        )}
      </Text>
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

/**
 * A crest (mock-up `crest`): initials in the jersey face inside a ring. `accent` rings it in the
 * accent (a team), `solid` fills it (the team on a banner), otherwise a quiet ring (a person).
 */
export function Crest({
  text,
  size = layout.avatar.md,
  tone = 'quiet',
}: {
  text: string;
  size?: number;
  tone?: 'quiet' | 'accent' | 'solid';
}) {
  const styles = useStyles();
  const theme = useTheme();
  const stage = useStage();
  const solid = tone === 'solid';
  return (
    <View
      aria-hidden
      style={[
        styles.crest,
        { width: size, height: size, borderRadius: size / 2 },
        tone === 'accent' && { borderColor: stage.accent },
        solid && { backgroundColor: theme.text.primary, borderColor: theme.text.primary },
      ]}
    >
      <Text
        variant="numeral"
        size={size >= layout.avatar.lg ? 'md' : size > layout.avatar.md ? 'count' : 'xs'}
        accessibilityRole="none"
        style={solid ? { color: theme.ground } : null}
      >
        {text}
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

/** A visible status line (mock-up `note` for status): glass, a bar of colour down the left. */
export function StatusLine({
  icon,
  children,
  color,
}: {
  icon: IconName;
  children: ReactNode;
  color?: string;
}) {
  const styles = useStyles();
  const theme = useTheme();
  const c = color ?? theme.text.primary;
  return (
    <View accessibilityRole="alert" style={[styles.status, { borderLeftColor: c }]}>
      <Icon name={icon} size={18} color={c} strokeWidth={2.2} />
      <Text variant="small" weight="semibold" style={styles.grow}>
        {children}
      </Text>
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
  screen: { flex: 1, backgroundColor: t.ground },
  content: { flexGrow: 1 },
  pinTop: { position: 'absolute', left: 0, right: 0, top: 0, zIndex: 2 },
  pinBottom: { position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 2 },
  scrim: { height: spacing['2xl'] },
  footer: {
    gap: spacing.sm + spacing['2xs'],
    paddingTop: spacing.snug,
    paddingHorizontal: spacing.md,
    borderTopWidth: 1,
    borderTopColor: t.stage.barEdge,
    boxShadow: [{ offsetX: 0, offsetY: -spacing.sm, blurRadius: spacing.lg, color: t.shadow.bar }],
  },
  barRow: {
    height: layout.app.topBar + spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.sm,
  },
  barLogo: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  back: {
    minHeight: layout.minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing['2xs'],
    paddingRight: spacing.sm,
  },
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
  crest: {
    borderWidth: 2,
    borderColor: t.stage.panelEdge,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    backgroundColor: colors.action,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: [
      { offsetX: 0, offsetY: 1, blurRadius: 0, color: alpha(colors.white, 0.5), inset: true },
      { offsetX: 0, offsetY: spacing.snug, blurRadius: spacing.xl, color: t.shadow.card },
    ],
  },
  status: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm + spacing['2xs'],
    paddingVertical: spacing.sm + spacing['2xs'],
    paddingHorizontal: spacing.snug + spacing['2xs'],
    borderRadius: radius.box,
    backgroundColor: t.stage.panel,
    borderWidth: 1,
    borderColor: t.stage.panelEdge,
    borderLeftWidth: 3,
  },
  grow: { flex: 1 },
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
