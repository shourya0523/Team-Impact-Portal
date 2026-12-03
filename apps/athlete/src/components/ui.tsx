import { router, Stack } from 'expo-router';
import { createContext, useContext, useState, type ReactElement, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedScrollHandler } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { alpha, colors, layout, radius, spacing } from '@team-impact/ui-tokens';
import { describeError, isNotFound } from '@/api/errors';
import type { Loadable } from '@/hooks/useApi';
import {
  Button,
  control,
  gradient,
  Icon,
  makeStyles,
  reading,
  Text,
  useScrollLight,
  useTeamLight,
  useTheme,
  type IconName,
} from '@/ui';

/**
 * App-level composites built on the src/ui primitives. Screens own their header (eyebrow plus a
 * condensed uppercase title), so the stack's native header is hidden on them.
 */

/** Room under scrolling content, before whatever floating chrome adds (see BottomChrome). */
const SCROLL_END = spacing.xl;

type ScreenProps = {
  eyebrow?: string;
  title: string;
  right?: ReactNode;
  /** Show a round back button before the title. */
  back?: boolean;
  /** Pinned over the content, e.g. the compose button. */
  floating?: ReactNode;
};

function ScreenHeader({ eyebrow, title, right, back }: ScreenProps) {
  const styles = useStyles();
  return (
    <View style={styles.header}>
      {back && <IconButton icon="back" label="Back" onPress={() => router.back()} />}
      <View style={styles.headerText}>
        {eyebrow && (
          <Text variant="eyebrow" color="attention">
            {eyebrow}
          </Text>
        )}
        <Text variant="display" size="lg" numberOfLines={2}>
          {title}
        </Text>
      </View>
      {right}
    </View>
  );
}

/** Scrolling one screen-length moves the lit edges across once. UI thread only: no re-render. */
const LIGHT_TRAVEL = 600;
const useLightOnScroll = () => {
  const light = useScrollLight();
  return useAnimatedScrollHandler((e) => {
    light.value = (e.contentOffset.y % LIGHT_TRAVEL) / LIGHT_TRAVEL;
  });
};

/**
 * How much of the bottom of the screen floating chrome covers (the tab bar): 0 outside the tabs.
 * Scrolling screens end that much lower and floating buttons sit that much higher.
 */
export const BottomChrome = createContext(0);

/** Same top and bottom room on every screen, scrolling or list. */
const useScreenContent = () => {
  const insets = useSafeAreaInsets();
  const chromeInset = useContext(BottomChrome);
  return {
    paddingTop: insets.top + spacing.md,
    paddingBottom: SCROLL_END + chromeInset,
    gap: spacing.md,
  };
};

const GLOW = 320;

/**
 * The ground light: a soft glow in the team's light at the top of every screen. One static view
 * (no blur, no animation), behind the content.
 */
function GroundLight() {
  const lit = useTeamLight();
  return (
    <View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        { height: GLOW },
        gradient(
          `radial-gradient(ellipse at 30% 0%, ${alpha(lit, 0.22)} 0%, ${alpha(lit, 0)} 70%)`,
        ),
      ]}
    />
  );
}

/** Lifts a screen's floating button (the home "+") clear of the tab bar. */
function Floating({ children }: { children: ReactNode }) {
  const chromeInset = useContext(BottomChrome);
  if (!children) return null;
  return (
    <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { bottom: chromeInset }]}>
      {children}
    </View>
  );
}

export function Screen({ children, ...props }: ScreenProps & { children?: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ headerShown: false, title: props.title }} />
      <GroundLight />
      <Animated.ScrollView
        contentContainerStyle={useScreenContent()}
        onScroll={useLightOnScroll()}
        scrollEventThrottle={16}
      >
        <ScreenHeader {...props} />
        {children}
      </Animated.ScrollView>
      <Floating>{props.floating}</Floating>
    </View>
  );
}

/**
 * A screen that is one long list loaded a page at a time (the home feed): `Screen`'s header, then
 * `top` (filters and the like), then the items, each in the gutter. Only the items on screen are
 * rendered. `onEndReached` asks for the next page, pulling down calls `onRefresh`; `empty` shows
 * while there are no items (the first load, its error, or nothing to show), `footer` after them.
 */
export function ScreenList<T extends { id: string }>({
  data,
  renderItem,
  top,
  empty,
  footer,
  onEndReached,
  refreshing = false,
  onRefresh,
  ...props
}: ScreenProps & {
  data: readonly T[];
  renderItem: (item: T) => ReactElement;
  top?: ReactNode;
  empty?: ReactElement;
  footer?: ReactElement | false | null;
  onEndReached?: () => void;
  refreshing?: boolean;
  onRefresh?: () => void;
}) {
  const styles = useStyles();
  const onScroll = useLightOnScroll();
  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ headerShown: false, title: props.title }} />
      <GroundLight />
      <Animated.FlatList
        onScroll={onScroll}
        scrollEventThrottle={16}
        data={data}
        keyExtractor={(item) => item.id}
        renderItem={({ item }: { item: T }) => (
          <View style={styles.gutter}>{renderItem(item)}</View>
        )}
        ListHeaderComponent={
          <View style={styles.listTop}>
            <ScreenHeader {...props} />
            {top}
          </View>
        }
        ListEmptyComponent={empty}
        ListFooterComponent={footer || null}
        onEndReached={onEndReached}
        refreshing={refreshing}
        onRefresh={onRefresh}
        contentContainerStyle={useScreenContent()}
      />
      <Floating>{props.floating}</Floating>
    </View>
  );
}

/** Horizontal padding for screen content. */
export function Gutter({
  children,
  gap = 'md',
}: {
  children: ReactNode;
  gap?: keyof typeof spacing;
}) {
  const styles = useStyles();
  return <View style={[styles.gutter, { gap: spacing[gap] }]}>{children}</View>;
}

const DOT = 10;

export function IconButton({
  icon,
  label,
  onPress,
  dot,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  dot?: boolean;
}) {
  const styles = useStyles();
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.iconButton,
        pressed && { backgroundColor: theme.tint.pressed },
      ]}
    >
      <Icon name={icon} size={20} />
      {dot && <View style={styles.dot} />}
    </Pressable>
  );
}

export function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={[styles.chip, selected ? styles.chipOn : styles.chipOff]}
    >
      <Text variant="small" weight="semibold" style={selected ? styles.onInverse : undefined}>
        {label}
      </Text>
    </Pressable>
  );
}

/** A segmented control, like the design's All / My team / Going. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  const styles = useStyles();
  return (
    <View accessibilityRole="tablist" accessibilityLabel={label} style={styles.segmented}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            style={[styles.segment, on && styles.segmentOn]}
          >
            <Text variant="small" weight="semibold" style={on ? styles.onInverse : undefined}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * Rules and disclaimers live behind this pill, never as a paragraph in the layout: tap to read,
 * tap again to tuck it away.
 */
export function Info({
  label,
  icon = 'info',
  children,
}: {
  label: string;
  /** `lock` for a privacy promise. */
  icon?: IconName;
  children: ReactNode;
}) {
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.info}>
      <Pressable
        onPress={() => setOpen((o) => !o)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={styles.infoPill}
      >
        <Icon name={icon} size={16} />
        <Text variant="small" weight="semibold">
          {label}
        </Text>
        <Icon name={open ? 'close' : 'chevron-down'} size={14} />
      </Pressable>
      {open && (
        <Text variant="small" color="secondary">
          {children}
        </Text>
      )}
    </View>
  );
}

export function SectionLabel({ children }: { children: string }) {
  const styles = useStyles();
  return (
    <Text variant="eyebrow" color="secondary" style={styles.section}>
      {children}
    </Text>
  );
}

const BAR = 4;

/** Step bars for the join flow. */
export function Progress({ step, total }: { step: number; total: number }) {
  const styles = useStyles();
  const theme = useTheme();
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 1, max: total, now: step }}
      style={styles.progress}
    >
      {Array.from({ length: total }, (_, i) => (
        <View
          key={i}
          style={[
            styles.bar,
            {
              backgroundColor: i < step ? colors.action : theme.hairline,
            },
          ]}
        />
      ))}
    </View>
  );
}

/** An error line under a form or list. */
export function ErrorText({ children }: { children: ReactNode }) {
  return (
    <Text weight="medium" color="attention" accessibilityRole="alert">
      {children}
    </Text>
  );
}

/**
 * Nothing to show, said kindly: the mockups' dashed box with a title, a line on why, and maybe a
 * way forward. For empty lists and for a whole screen that couldn't load.
 */
export function EmptyState({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: { label: string; onPress: () => void };
}) {
  const styles = useStyles();
  return (
    <View style={styles.empty}>
      <Text variant="display" size="xs" color="ink" style={styles.center}>
        {title}
      </Text>
      {children && (
        <Text variant="small" color="secondary" style={styles.center}>
          {children}
        </Text>
      )}
      {action && (
        <Button label={action.label} variant="secondary" size="sm" onPress={action.onPress} />
      )}
    </View>
  );
}

type PageFailure = { error: Error; during: 'more' | 'refresh' } | null;

/**
 * Under a paged list: a spinner while the next page loads, why it failed with a way to try again,
 * or a line saying that's everything. The items already shown stay above it. A failed refresh
 * shows at the top instead (`RefreshError`), where the pull was.
 */
export function PageFooter({
  loading,
  failure,
  caughtUp,
  onRetry,
}: {
  loading: boolean;
  failure: PageFailure;
  caughtUp: boolean;
  onRetry: () => void;
}) {
  const styles = useStyles();
  const theme = useTheme();
  if (loading) {
    return (
      <ActivityIndicator
        color={theme.text.primary}
        style={styles.loading}
        accessibilityLabel="Loading more posts"
      />
    );
  }
  if (failure?.during === 'more') {
    return (
      <View style={[styles.gutter, styles.footer]}>
        <ErrorText>Couldn’t load more: {describeError(failure.error)}</ErrorText>
        <Button label="Try again" variant="secondary" size="sm" onPress={onRetry} />
      </View>
    );
  }
  if (!caughtUp) return null;
  return (
    <Text variant="small" color="secondary" style={[styles.center, styles.caughtUp]}>
      You’re all caught up
    </Text>
  );
}

/** Above a paged list: a pull to refresh that failed. What's shown stays, and paging still works. */
export function RefreshError({ failure, onRetry }: { failure: PageFailure; onRetry: () => void }) {
  const styles = useStyles();
  if (failure?.during !== 'refresh') return null;
  return (
    <View style={[styles.gutter, styles.footer]}>
      <ErrorText>Couldn’t refresh: {describeError(failure.error)}</ErrorText>
      <Button label="Try again" variant="secondary" size="sm" onPress={onRetry} />
    </View>
  );
}

/**
 * Loading and error states, the same on every screen. Opt in per screen: `loading` replaces the
 * spinner (the feeds' skeleton), `onRetry` turns the error line into a box with "Try again", and
 * `notFound` replaces the error for a 404 (something removed or hidden from you).
 */
export function Async<T>({
  state,
  children,
  loading,
  onRetry,
  notFound,
}: {
  state: Loadable<T>;
  children: (data: T) => ReactNode;
  loading?: ReactNode;
  onRetry?: () => void;
  notFound?: ReactNode;
}) {
  const styles = useStyles();
  const theme = useTheme();
  if (state.status === 'loading')
    return loading ?? <ActivityIndicator color={theme.text.primary} style={styles.loading} />;
  if (state.status === 'error') {
    if (notFound && isNotFound(state.error)) return <>{notFound}</>;
    return (
      <View style={styles.gutter}>
        {onRetry ? (
          <EmptyState title="Couldn’t load this" action={{ label: 'Try again', onPress: onRetry }}>
            {describeError(state.error)}
          </EmptyState>
        ) : (
          <ErrorText>Couldn’t load this: {describeError(state.error)}</ErrorText>
        )}
      </View>
    );
  }
  return <>{children(state.data)}</>;
}

const useStyles = makeStyles((t) => ({
  screen: { flex: 1, backgroundColor: t.ground },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  headerText: { flex: 1, gap: spacing.xs },
  gutter: { paddingHorizontal: spacing.md },
  listTop: { gap: spacing.md },
  footer: { gap: spacing.sm, alignItems: 'flex-start' },
  empty: {
    ...reading(t),
    borderRadius: radius.box,
    padding: spacing.lg,
    alignItems: 'center',
    gap: spacing.sm,
  },
  center: { textAlign: 'center' },
  iconButton: {
    width: layout.minTouchTarget,
    height: layout.minTouchTarget,
    borderRadius: radius.control,
    ...control(t),
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    position: 'absolute',
    top: 9,
    right: 10,
    width: DOT,
    height: DOT,
    borderRadius: DOT / 2,
    backgroundColor: colors.action,
  },
  chip: {
    minHeight: layout.chipHeight,
    paddingHorizontal: spacing.md,
    borderRadius: radius.control,
    justifyContent: 'center',
  },
  // Selected chips and segments invert: the text colour as the fill, the ground as the label.
  chipOn: { backgroundColor: t.text.primary, borderWidth: 1, borderColor: t.text.primary },
  chipOff: { borderWidth: 1, borderColor: t.glass.light.border },
  onInverse: { color: t.ground },
  segmented: {
    flexDirection: 'row',
    gap: spacing.xs,
    padding: spacing.xs,
    borderRadius: radius.box,
    ...control(t),
  },
  segmentOn: { backgroundColor: t.text.primary },
  segment: {
    flex: 1,
    minHeight: layout.chipHeight,
    borderRadius: radius.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  info: { gap: spacing.sm, alignItems: 'flex-start' },
  infoPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.tight,
    minHeight: layout.minTouchTarget,
    paddingHorizontal: spacing.snug,
    borderRadius: radius.tag,
    ...control(t),
  },
  section: { paddingHorizontal: spacing.md, marginTop: spacing.xs },
  progress: { flexDirection: 'row', gap: spacing.xs, flex: 1 },
  bar: { flex: 1, height: BAR, borderRadius: BAR / 2 },
  loading: { marginTop: spacing.lg },
  caughtUp: { marginTop: spacing.lg },
}));
