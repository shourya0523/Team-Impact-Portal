import { Stack, useIsFocused, type Href } from 'expo-router';
import {
  createContext,
  useContext,
  useId,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, { useAnimatedScrollHandler } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { alpha, colors, layout, radius, spacing, type Theme } from '@team-impact/ui-tokens';
import { describeError, isNotFound } from '@/api/errors';
import type { Loadable } from '@/hooks/useApi';
import {
  Button,
  chrome,
  control,
  gradient,
  haptics,
  Icon,
  lightAt,
  makeStyles,
  panel,
  reading,
  StageLight,
  Text,
  useScrollLight,
  useTheme,
  type IconName,
} from '@/ui';
import { TitleBlock, TopBar } from '@/components/stage';

/**
 * App-level composites built on the src/ui primitives. Screens own their header (eyebrow plus a
 * condensed uppercase title), so the stack's native header is hidden on them.
 */

/** Room under scrolling content, before whatever floating chrome adds (see BottomChrome). */
const SCROLL_END = spacing.xl;

/**
 * Who is hiding the floating tab bar right now. A flow screen with a pinned footer (compose, the
 * card editor, a confirm) hides it while it is focused, as the mock-ups draw them; the bar reads
 * this one store, so nothing else re-renders.
 */
const tabBarHiders = new Set<string>();
const tabBarListeners = new Set<() => void>();
const tabBarChanged = () => tabBarListeners.forEach((l) => l());
const subscribeTabBar = (l: () => void) => {
  tabBarListeners.add(l);
  return () => tabBarListeners.delete(l);
};
const tabBarHidden = () => tabBarHiders.size > 0;

/** True while a focused screen has asked for the tab bar to go. The tab bar reads it. */
export const useTabBarHidden = () =>
  useSyncExternalStore(subscribeTabBar, tabBarHidden, tabBarHidden);

/** Hide the floating tab bar while this screen is focused (and `hide` is true). */
export function useHideTabBar(hide = true) {
  const focused = useIsFocused();
  const id = useId();
  useLayoutEffect(() => {
    if (!hide || !focused) return;
    tabBarHiders.add(id);
    tabBarChanged();
    return () => {
      tabBarHiders.delete(id);
      tabBarChanged();
    };
  }, [hide, focused, id]);
}

type ScreenProps = {
  eyebrow?: string;
  title: string;
  /** The words of the title drawn in the accent ("MY CARD" with "card"); `true` for all of it. */
  accent?: string | true;
  /** Beside the title (the mock-ups' "Filters · 2", "+ New list"). */
  right?: ReactNode;
  /**
   * A pinned glass top bar with a back chevron and the screen it returns to ("Home", "Card"):
   * `true` for a plain "Back". The title block still draws under it.
   */
  back?: string | true;
  /** The top bar's close cross instead (a form you can abandon). */
  close?: boolean;
  /** Where back goes when the screen was opened directly (a deep link or a reload). */
  fallback?: Href;
  /** On the right of the top bar (the report flag). */
  barRight?: ReactNode;
  /**
   * Custom chrome pinned over the top instead of the top bar and title block (the home brand bar,
   * the sign-up flow's bar). The content starts below it and scrolls under its glass.
   */
  bar?: ReactNode;
  /**
   * The screen's actions, pinned at the bottom on glass (mock-up `footer`): Post, Save, Publish.
   * The floating tab bar steps aside while the screen is focused, as the mock-ups draw it.
   */
  footer?: ReactNode;
  /** Pinned over the content, e.g. the compose button. */
  floating?: ReactNode;
  /** The navy brand ground (signed-out and milestone screens) instead of the black stage. */
  ground?: 'stage' | 'navy';
  /**
   * A flow screen that lays out its own heading (the sign-up flow): no title block, the content
   * starts right under the bar or the safe area with no gap between children, and fills the height.
   */
  flush?: boolean;
  /** No title block: the screen draws its own heading (a profile's crest and name). */
  hideTitle?: boolean;
};

const hasTopBar = (p: ScreenProps) => !!(p.back || p.close);

function ScreenHeader({ eyebrow, title, accent, right, bar, hideTitle, flush }: ScreenProps) {
  if (bar || hideTitle || flush) return null;
  return <TitleBlock eyebrow={eyebrow} title={title} accent={accent} right={right} />;
}

/** The bar a screen pins over its top: its own chrome, or the top bar for back / close. */
const pinnedBar = (p: ScreenProps) =>
  p.bar ??
  (hasTopBar(p) ? (
    <TopBar
      back={p.back === true ? 'Back' : p.back}
      close={p.close}
      fallback={p.fallback}
      right={p.barRight}
    />
  ) : null);

/**
 * Scrolling drifts the stage light sideways and back (`lightAt`), and every lit edge with it. UI
 * thread only: one shared value, no re-render.
 */
const useLightOnScroll = () => {
  const light = useScrollLight();
  return useAnimatedScrollHandler((e) => {
    light.value = lightAt(e.contentOffset.y);
  });
};

/** A pinned piece's height, so the content can clear it. */
const useRoom = () => {
  const [room, setRoom] = useState(0);
  return {
    room,
    onLayout: (e: LayoutChangeEvent) => setRoom(Math.round(e.nativeEvent.layout.height)),
  };
};

/**
 * How much of the bottom of the screen floating chrome covers (the tab bar): 0 outside the tabs
 * and on a screen that hides it. Scrolling screens end that much lower and floating buttons sit
 * that much higher.
 */
export const BottomChrome = createContext(0);

/**
 * Same top and bottom room on every screen, scrolling or list: below the pinned bar (or the safe
 * area), and above the pinned footer (or the tab bar, when the screen has no footer).
 */
const useScreenContent = (barRoom: number | null, footerRoom: number | null, flush?: boolean) => {
  const insets = useSafeAreaInsets();
  const below = useContext(BottomChrome);
  return {
    paddingTop:
      barRoom === null ? insets.top + (flush ? 0 : spacing.sm) : barRoom + (flush ? 0 : spacing.md),
    paddingBottom:
      (flush ? spacing.lg : SCROLL_END) + (footerRoom ?? (below || (flush ? insets.bottom : 0))),
    gap: flush ? 0 : spacing.md,
    flexGrow: flush ? 1 : undefined,
  };
};

/** Lifts a screen's floating button (the home "+") clear of the tab bar. */
function Floating({ children, bottom }: { children: ReactNode; bottom: number }) {
  if (!children) return null;
  return (
    <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { bottom }]}>
      {children}
    </View>
  );
}

/**
 * The pinned action area (mock-up `footer`): glass, a hairline and a shadow above it. On the navy
 * ground a short scrim fades the content into it.
 */
function Footer({
  children,
  navy,
  onLayout,
}: {
  children: ReactNode;
  navy: boolean;
  onLayout: (e: LayoutChangeEvent) => void;
}) {
  const styles = useStyles();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.footerDock} pointerEvents="box-none" onLayout={onLayout}>
      {navy && (
        <View
          pointerEvents="none"
          style={[
            styles.footerScrim,
            gradient(
              `linear-gradient(180deg, ${alpha(theme.groundStops.bottom, 0)} 0%, ${alpha(theme.groundStops.bottom, 0.9)} 100%)`,
            ),
          ]}
        />
      )}
      <View
        style={[
          styles.footer,
          chrome(theme, 'bar'),
          { paddingBottom: insets.bottom + spacing.lg + spacing.xs },
        ]}
      >
        {children}
      </View>
    </View>
  );
}

/** Two footer buttons side by side (Save draft / Publish, Clear / Apply). */
export function FooterRow({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return <View style={styles.footerRow}>{children}</View>;
}

/** The navy ground: the brand gradient from the top, the stage light over it. */
const navyGround = (t: Theme) =>
  gradient(
    `linear-gradient(180deg, ${t.groundStops.top} 0%, ${t.groundStops.mid} 38%, ${t.groundStops.bottom} 68%)`,
  );

/**
 * Every screen's frame: the ground and its light, a pinned bar (the top bar for `back` / `close`,
 * or custom chrome), the title block, the scrolling content and an optional pinned footer.
 */
export function Screen({
  children,
  contentStyle,
  ...props
}: ScreenProps & { children?: ReactNode; contentStyle?: StyleProp<ViewStyle> }) {
  const styles = useStyles();
  const theme = useTheme();
  const top = useRoom();
  const foot = useRoom();
  const below = useContext(BottomChrome);
  const bar = pinnedBar(props);
  const footer = !!props.footer;
  useHideTabBar(footer);
  const content = useScreenContent(bar ? top.room : null, footer ? foot.room : null, props.flush);
  return (
    <View style={[styles.screen, props.ground === 'navy' && navyGround(theme)]}>
      <Stack.Screen options={{ headerShown: false, title: props.title }} />
      <StageLight />
      <Animated.ScrollView
        contentContainerStyle={[content, contentStyle]}
        onScroll={useLightOnScroll()}
        scrollEventThrottle={16}
        keyboardShouldPersistTaps="handled"
      >
        <ScreenHeader {...props} bar={props.bar} />
        {children}
      </Animated.ScrollView>
      {bar && (
        <View pointerEvents="box-none" style={styles.pinned} onLayout={top.onLayout}>
          {bar}
        </View>
      )}
      <Floating bottom={footer ? foot.room : below}>{props.floating}</Floating>
      {footer && (
        <Footer navy={props.ground === 'navy'} onLayout={foot.onLayout}>
          {props.footer}
        </Footer>
      )}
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
  bleed,
  ...props
}: Omit<ScreenProps, 'footer'> & {
  /** Items run edge to edge (feed rows split by hairlines) instead of sitting in the gutter. */
  bleed?: boolean;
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
  const head = useRoom();
  const below = useContext(BottomChrome);
  const bar = pinnedBar(props);
  const content = useScreenContent(bar ? head.room : null, null);
  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ headerShown: false, title: props.title }} />
      <StageLight />
      <Animated.FlatList
        onScroll={onScroll}
        scrollEventThrottle={16}
        data={data}
        keyExtractor={(item) => item.id}
        renderItem={({ item }: { item: T }) =>
          bleed ? renderItem(item) : <View style={styles.gutter}>{renderItem(item)}</View>
        }
        ListHeaderComponent={
          <View style={[styles.listTop, bleed && styles.listTopBleed]}>
            <ScreenHeader {...props} />
            {top}
          </View>
        }
        ListEmptyComponent={empty}
        ListFooterComponent={footer || null}
        onEndReached={onEndReached}
        refreshing={refreshing}
        onRefresh={onRefresh}
        contentContainerStyle={bleed ? [content, styles.bleed] : content}
        progressViewOffset={bar ? head.room : undefined}
      />
      {bar && (
        <View pointerEvents="box-none" style={styles.pinned} onLayout={head.onLayout}>
          {bar}
        </View>
      )}
      <Floating bottom={below}>{props.floating}</Floating>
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
  quiet,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  dot?: boolean;
  /** No surface, a muted glyph: for a row of actions under a post. */
  quiet?: boolean;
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
        quiet && styles.quiet,
        pressed && { backgroundColor: theme.tint.pressed },
      ]}
    >
      <Icon name={icon} size={20} color={quiet ? theme.text.muted : undefined} />
      {dot && <View style={styles.dot} />}
    </Pressable>
  );
}

/**
 * A chip (mock-up `chip`): a filter, a choice or a small action. Selected chips invert. `icon`
 * leads the label (a lock on a private community, a check on "Requested"); `radio` makes it one
 * choice of a radio group; `disabled` makes it inert.
 */
export function Chip({
  label,
  selected,
  onPress,
  icon,
  radio,
  disabled,
  accessibilityLabel,
}: {
  label: string;
  selected: boolean;
  onPress?: () => void;
  icon?: IconName;
  radio?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
}) {
  const styles = useStyles();
  const theme = useTheme();
  const fg = selected ? theme.ground : theme.text.primary;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole={radio ? 'radio' : 'button'}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={
        radio ? { checked: selected, disabled } : { selected, disabled: !!disabled }
      }
      style={({ pressed }) => [
        styles.chip,
        selected ? styles.chipOn : styles.chipOff,
        pressed && !selected && { backgroundColor: theme.tint.pressed },
        disabled && !selected && { opacity: theme.disabledOpacity },
      ]}
    >
      {icon && <Icon name={icon} size={16} strokeWidth={2.4} color={fg} />}
      <Text variant="label" style={{ color: fg }}>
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
            onPress={() => {
              if (!on) haptics.select();
              onChange(o.value);
            }}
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

/** The info disclosure pill: CLAUDE.md calls it `InfoPill`. */
export const InfoPill = (props: Parameters<typeof Info>[0]) => Info(props);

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
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.info}>
      <Pressable
        onPress={() => setOpen((o) => !o)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        hitSlop={spacing.tight}
        style={({ pressed }) => [styles.infoPill, pressed && { opacity: 0.8 }]}
      >
        <Icon name={icon} size={16} color={theme.stage.accent} />
        <Text variant="small" weight="semibold">
          {label}
        </Text>
        <Icon name={open ? 'close' : 'chevron-down'} size={14} color={theme.text.muted} />
      </Pressable>
      {open && (
        <Text variant="small" color="secondary" style={styles.infoBody}>
          {children}
        </Text>
      )}
    </View>
  );
}

/**
 * A section heading (mock-up `label`). It carries its own gutter; `inGutter` drops it for a heading
 * inside `Gutter` (a form's sections), spaced from the field above unless it is the `first`.
 */
export function SectionLabel({
  children,
  inGutter,
  first,
}: {
  children: string;
  inGutter?: boolean;
  first?: boolean;
}) {
  const styles = useStyles();
  return (
    <Text
      variant="eyebrow"
      color="secondary"
      style={inGutter ? [styles.sectionIn, first && styles.sectionFirst] : styles.section}
    >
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
      <View style={[styles.gutter, styles.pageFooter]}>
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
    <View style={[styles.gutter, styles.pageFooter]}>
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
  pinned: { position: 'absolute', left: 0, right: 0, top: 0, zIndex: 2 },
  footerDock: { position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 2 },
  footerScrim: { height: spacing['2xl'] },
  footer: {
    gap: spacing.sm + spacing['2xs'],
    paddingTop: spacing.snug,
    paddingHorizontal: spacing.md,
    borderTopWidth: 1,
    borderTopColor: t.stage.barEdge,
    boxShadow: [{ offsetX: 0, offsetY: -spacing.sm, blurRadius: spacing.lg, color: t.shadow.bar }],
  },
  footerRow: { flexDirection: 'row', gap: spacing.sm + spacing['2xs'] },
  gutter: { paddingHorizontal: spacing.md },
  listTop: { gap: spacing.md },
  listTopBleed: { marginBottom: spacing.sm },
  bleed: { gap: 0 },
  pageFooter: { gap: spacing.sm, alignItems: 'flex-start' },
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
  quiet: { backgroundColor: 'transparent', borderWidth: 0 },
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
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.tight,
    paddingHorizontal: spacing.md,
    borderRadius: radius.control,
  },
  // Selected chips and segments invert: the text colour as the fill, the ground as the label.
  chipOn: { backgroundColor: t.text.primary, borderWidth: 1, borderColor: t.text.primary },
  chipOff: { borderWidth: 1, borderColor: t.stage.panelEdge },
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
    ...panel(t),
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.tight,
    minHeight: layout.pill.info + spacing.tight,
    paddingHorizontal: spacing.snug,
    borderRadius: radius.tag,
  },
  infoBody: { maxWidth: layout.app.photo },
  section: { paddingHorizontal: spacing.md, marginTop: spacing.xs },
  sectionIn: { marginTop: spacing.md + spacing.xs, marginBottom: spacing.none - spacing.xs },
  sectionFirst: { marginTop: spacing.none },
  progress: { flexDirection: 'row', gap: spacing.xs, flex: 1 },
  bar: { flex: 1, height: BAR, borderRadius: BAR / 2 },
  loading: { marginTop: spacing.lg },
  caughtUp: { marginTop: spacing.lg },
}));
