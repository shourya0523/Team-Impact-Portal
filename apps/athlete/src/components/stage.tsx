import { router, type Href } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import Animated, {
  interpolate,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { alpha, colors, duration, layout, press, radius, spacing } from '@team-impact/ui-tokens';
import {
  chrome,
  ease,
  gradient,
  haptics,
  Icon,
  LitBorder,
  LitEdge,
  Logo,
  makeStyles,
  panel,
  RingAvatar,
  springConfig,
  Text,
  useReducedMotion,
  useStage,
  useTheme,
  type IconName,
} from '@/ui';

/**
 * The stage composites from the approved mock-ups (kit helpers in brackets): the brand top bar
 * (`topbar`), the plain back bar (`backbar`), the page title block (`title_block`), community tiles
 * (`tiles`), the match ticket (`ticket`), the round compose button (`fab`), nav rows, action tiles,
 * the hint pill and the stamp. All colours come from the theme and the stage light, so both themes
 * work and the team colour lights them.
 */

const T = layout.app;
/** How long the ticket stub takes to tear off and fall away. */
const TEAR_MS = 560;
/** The Going stamp lands once the stub is mostly gone. */
const STAMP_AT_MS = 320;
/** The stub's path as it tears: a little lift and tip at the perforation, then a drop. */
const TEAR_PATH = { at: [0, 0.35, 1], x: [0, 4, 30], y: [0, -2, 50], turn: [0, 9, 28] };
/** The unread dot on the bell. */
const DOT = 10;

const isWordChar = (c: string | undefined) => !!c && /[A-Za-z0-9’']/.test(c);

/** Splits a title around its accent run (case-insensitive, whole words); `true` lights all of it. */
const splitAccent = (title: string, accent?: string | true): [string, string, string] => {
  if (accent === true) return ['', title, ''];
  if (!accent) return [title, '', ''];
  const hay = title.toLowerCase();
  const needle = accent.toLowerCase();
  for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, at + 1)) {
    const end = at + needle.length;
    if (!isWordChar(title[at - 1]) && !isWordChar(title[end]))
      return [title.slice(0, at), title.slice(at, end), title.slice(end)];
  }
  return [title, '', ''];
};

/**
 * A display title with a run of words in the accent ("MY *CARD*", "Make a *new code*"). `accent`
 * names the words (case-insensitive) or is `true` for all of it; `color` overrides the accent (the
 * pale accent on navy or a photo).
 */
export function AccentTitle({
  title,
  accent,
  size = 'xl',
  color,
  center,
  onFill,
}: {
  title: string;
  accent?: string | true;
  size?: 'xxl' | 'xl' | 'lg' | 'md' | 'sm';
  color?: string;
  center?: boolean;
  /** White lettering (over a photo). */
  onFill?: boolean;
}) {
  const stage = useStage();
  const [head, lit, tail] = splitAccent(title, accent);
  return (
    <Text
      variant="display"
      size={size}
      color={onFill ? 'onFill' : 'ink'}
      style={center ? { textAlign: 'center' } : null}
    >
      {head}
      {lit ? (
        <Text
          variant="display"
          size={size}
          accessibilityRole="none"
          style={{ color: color ?? stage.accent }}
        >
          {lit}
        </Text>
      ) : null}
      {tail}
    </Text>
  );
}

/** Page title block (mock-up `title_block`): the red eyebrow over the display title. */
export function TitleBlock({
  eyebrow,
  title,
  accent,
  right,
}: {
  eyebrow?: string;
  title: string;
  accent?: string | true;
  right?: ReactNode;
}) {
  const styles = useStyles();
  const stage = useStage();
  return (
    <View style={styles.titleBlock}>
      <View style={styles.grow}>
        {eyebrow && (
          <Text variant="eyebrow" style={{ color: stage.accent }}>
            {eyebrow}
          </Text>
        )}
        <AccentTitle title={title} accent={accent} />
      </View>
      {right}
    </View>
  );
}

/** A section title in the display face (mock-up `h2`): "Make a *new code*", "Team *colour*". */
export function SectionTitle({ title, accent }: { title: string; accent?: string | true }) {
  const styles = useStyles();
  return (
    <View style={styles.sectionTitle}>
      <AccentTitle title={title} accent={accent} size="sm" />
    </View>
  );
}

/** Bell (with an unread dot) as the top bar draws it: no box, just the glyph. */
export function BellButton({ unread = 0, onPress }: { unread?: number; onPress: () => void }) {
  const styles = useStyles();
  const dot = unread > 0;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={dot ? `Notifications, ${unread} unread` : 'Notifications'}
      style={({ pressed }) => [styles.bell, pressed && styles.pressed]}
    >
      <Icon name="bell" size={24} />
      {dot && <View style={styles.bellDot} />}
    </Pressable>
  );
}

/**
 * The brand top bar (mock-up `topbar`): logo and "TEAM IMPACT" in the display face, the bell and
 * your avatar, then whatever sits under it (the community tiles), and a lit line along the bottom.
 * Glass chrome: blurred on the web, a translucent wash on native. Screens pin it over their list.
 */
export function BrandBar({
  me,
  unread,
  children,
}: {
  me?: { name: string; photoUrl?: string | null } | null;
  /** How many notifications are unread; the bell shows a dot when there are any. */
  unread?: number;
  children?: ReactNode;
}) {
  const styles = useStyles();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bar, chrome(theme, 'bar'), { paddingTop: insets.top }]}>
      <View style={styles.barRow}>
        <View style={styles.brand}>
          <Logo size="xs" variant={theme.name === 'dark' ? 'dark' : 'light'} />
          <Text variant="display" size="md" accessibilityRole="header">
            Team Impact
          </Text>
        </View>
        <BellButton unread={unread} onPress={() => router.push('/home/notifications')} />
        {me && (
          <Pressable
            onPress={() => router.push('/me')}
            accessibilityRole="button"
            accessibilityLabel="Your profile"
            hitSlop={spacing.xs}
          >
            <RingAvatar name={me.name} uri={me.photoUrl} />
          </Pressable>
        )}
      </View>
      {children}
      <LitEdge />
    </View>
  );
}

/** Leave a screen: back if there is somewhere to go back to, otherwise to `fallback`. */
export const leave = (fallback?: Href) => () =>
  router.canGoBack() || !fallback ? router.back() : router.replace(fallback);

/**
 * The pinned top bar of a pushed screen (mock-up `topbar`): glass chrome with a lit line along its
 * bottom edge, a back chevron with the place it returns to ("Home", "Card") or a close cross (a
 * form you can abandon), an optional action on the right, and with `logo` the brand mark in the
 * middle (the sign-up flow). `Screen back=` / `close` draw it; pass it to `bar=` for custom chrome.
 */
export function TopBar({
  back,
  close,
  fallback,
  onBack,
  right,
  logo,
}: {
  /** The screen it returns to; shown beside the chevron. */
  back?: string;
  close?: boolean;
  /** Where it goes when the screen was opened directly (a deep link or a reload). */
  fallback?: Href;
  /** Instead of going back (a flow that steps back within itself). */
  onBack?: () => void;
  right?: ReactNode;
  logo?: boolean;
}) {
  const styles = useStyles();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bar, styles.barShadow, chrome(theme, 'bar'), { paddingTop: insets.top }]}>
      <View style={styles.topRow}>
        {logo && (
          <View pointerEvents="none" style={styles.topLogo}>
            <Logo size="xs" variant={theme.name === 'dark' ? 'dark' : 'light'} />
          </View>
        )}
        <Pressable
          onPress={onBack ?? leave(fallback)}
          accessibilityRole="button"
          accessibilityLabel={
            close ? 'Close' : back && back !== 'Back' ? `Back to ${back}` : 'Back'
          }
          hitSlop={spacing.xs}
          style={({ pressed }) => [styles.back, pressed && styles.pressed]}
        >
          <Icon name={close ? 'close' : 'back'} size={26} strokeWidth={2.2} />
          {!close && back ? <Text weight="semibold">{back}</Text> : null}
        </Pressable>
        <View style={styles.grow} />
        {right}
      </View>
      <LitEdge />
    </View>
  );
}

export type NoteTone = 'neutral' | 'ink' | 'accent' | 'good' | 'warn' | 'attention';

/**
 * A short visible status line (mock-up `note`): glass, a bar of colour down the left, an icon and
 * one bold line ("Saved. Your team sees the new name now."). Rules and disclaimers go behind an
 * `InfoPill` instead.
 */
export function StatusNote({
  icon = 'check',
  tone = 'accent',
  children,
}: {
  icon?: IconName;
  tone?: NoteTone;
  children: ReactNode;
}) {
  const styles = useStyles();
  const theme = useTheme();
  const stage = useStage();
  const color =
    tone === 'neutral'
      ? theme.text.muted
      : tone === 'ink'
        ? theme.text.primary
        : tone === 'accent'
          ? stage.accent
          : tone === 'attention'
            ? theme.attention.text
            : theme.stage[tone];
  const neutral = tone === 'neutral';
  return (
    <View
      accessibilityRole={neutral ? undefined : 'alert'}
      accessibilityLiveRegion={neutral ? undefined : 'polite'}
      style={[styles.note, neutral ? styles.noteQuiet : { borderLeftColor: color }]}
    >
      <Icon name={icon} size={18} color={color} strokeWidth={2.4} />
      <Text variant="small" weight="semibold" style={styles.grow}>
        {children}
      </Text>
    </View>
  );
}

export type Tile = {
  id: string;
  label: string;
  /** Two letters in the jersey face, or an icon. */
  mono?: string;
  icon?: IconName;
  /** Ring lit in accent → team (your team, Team Impact); otherwise a quiet ring. */
  lit?: boolean;
  locked?: boolean;
  onPress: () => void;
};

/** Community shortcuts (mock-up `tiles`): square glass tiles inside a matching square ring, a lock on your team (members only). */
export function CommunityTiles({ tiles, label }: { tiles: Tile[]; label: string }) {
  const styles = useStyles();
  const stage = useStage();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.tiles}
      accessibilityLabel={label}
    >
      {tiles.map((x) => (
        <Pressable
          key={x.id}
          onPress={x.onPress}
          accessibilityRole="button"
          accessibilityLabel={x.locked ? `${x.label}, members only` : x.label}
          style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
        >
          <View
            style={[
              styles.tileRing,
              x.lit
                ? gradient(`linear-gradient(135deg, ${stage.accent} 0%, ${stage.light} 100%)`)
                : styles.tileRingQuiet,
            ]}
          >
            <View style={styles.tileFace}>
              {x.icon ? (
                <Icon name={x.icon} size={18} />
              ) : (
                <Text variant="numeral" size="xs">
                  {x.mono}
                </Text>
              )}
            </View>
            {x.locked && (
              <View style={styles.lock}>
                <Icon name="lock" size={12} strokeWidth={2.4} />
              </View>
            )}
          </View>
          <Text variant="caption" weight="semibold" color="secondary" numberOfLines={1}>
            {x.label}
          </Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

/**
 * The match ticket (mock-up `ticket`): a lit-border stub with the eyebrow ("NEXT UP · SAT 1:00 PM ·
 * KRAFT FIELD"), the two sides in the display face with "vs" in the jersey face, and a torn-off
 * stub ("ADMIT 1") behind a perforation.
 */
export function Ticket({
  eyebrow,
  home,
  away,
  title,
  stub = { label: 'Admit', value: '1' },
  onPress,
  accessibilityLabel,
  torn = false,
}: {
  eyebrow: string;
  home?: string;
  away?: string;
  /** Used instead of home/away for anything that isn't a match. */
  title?: string;
  stub?: { label: string; value: string };
  onPress?: () => void;
  accessibilityLabel?: string;
  /**
   * You're going: the stub is torn off and a Going stamp sits in its place. Changing it to true
   * tears the stub (it tips at the perforation and falls away, with a buzz) and stamps the ticket;
   * back to false, the stub fades back as if never torn. A ticket that loads already torn just
   * shows the stamp. Reduced motion: the stub fades instead of falling.
   */
  torn?: boolean;
}) {
  const styles = useStyles();
  const stage = useStage();
  const reduced = useReducedMotion();
  const tear = useSharedValue(torn ? 1 : 0);
  const [stamped, setStamped] = useState(torn);
  const was = useRef(torn);

  useEffect(() => {
    if (was.current === torn) return;
    was.current = torn;
    const fade = { duration: duration.small, reduceMotion: ReduceMotion.Never };
    if (!torn) {
      setStamped(false);
      tear.set(withTiming(0, fade));
      return;
    }
    haptics.commit();
    tear.set(
      reduced ? withTiming(1, fade) : withTiming(1, { duration: TEAR_MS, easing: ease.cardDeal }),
    );
    const id = setTimeout(() => {
      setStamped(true);
      haptics.land();
    }, STAMP_AT_MS);
    return () => clearTimeout(id);
  }, [torn, reduced, tear]);

  const stubStyle = useAnimatedStyle(() => {
    const t = tear.get();
    const { at, x, y, turn } = TEAR_PATH;
    if (reduced) return { opacity: 1 - t, transform: [] };
    return {
      opacity: interpolate(t, at, [1, 1, 0]),
      transform: [
        { translateX: interpolate(t, at, x) },
        { translateY: interpolate(t, at, y) },
        { rotate: `${interpolate(t, at, turn)}deg` },
      ],
    };
  });
  return (
    <LitBorder
      onPress={onPress}
      accessibilityLabel={accessibilityLabel}
      contentStyle={styles.ticket}
    >
      <View style={styles.ticketMain}>
        <Text variant="eyebrow" style={{ color: stage.accent }} numberOfLines={2}>
          {eyebrow}
        </Text>
        {home && away ? (
          <Text variant="display" size="md" numberOfLines={1} style={styles.ticketTitle}>
            {home}
            <Text
              variant="numeral"
              size="xs"
              style={{ color: stage.accent }}
              accessibilityRole="none"
            >
              {'  vs  '}
            </Text>
            {away}
          </Text>
        ) : (
          <Text variant="display" size="md" numberOfLines={2} style={styles.ticketTitle}>
            {title}
          </Text>
        )}
      </View>
      <View style={styles.stubSlot}>
        <Animated.View style={[styles.stub, stubStyle]}>
          <Text variant="caption" weight="semibold" color="secondary" style={styles.caps}>
            {stub.label}
          </Text>
          <Text variant="numeral" size="ticket">
            {stub.value}
          </Text>
        </Animated.View>
        {stamped && (
          <View style={styles.stampSpot} pointerEvents="none">
            {/* Sized to its label, so the stamp never takes the slot's narrow width. */}
            <View>
              <Stamp label="Going" />
            </View>
          </View>
        )}
      </View>
    </LitBorder>
  );
}

/** The round "new post" button (mock-up `fab`): action red, icon only, a soft glow under it. */
export function Fab({
  label,
  icon = 'plus',
  onPress,
}: {
  label: string;
  icon?: IconName;
  onPress: () => void;
}) {
  const styles = useStyles();
  const reduced = useReducedMotion();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.fab, pressed && !reduced && styles.fabPressed]}
    >
      <Icon name={icon} size={30} color={colors.white} strokeWidth={2.4} />
    </Pressable>
  );
}

/**
 * A full-width row that opens a page (mock-up `nav_row` / `rowlink`): an icon or something else on
 * the left (a mini card, a crest), a title and a line under it, a chevron. `quiet` greys the title
 * and drops the chevron (Sign out); `top` draws the hairline above it. With no `onPress` it is a
 * plain row.
 */
export function NavRow({
  icon,
  left,
  title,
  sub,
  onPress,
  quiet,
  top = true,
  chevron = true,
  accessibilityRole = 'button',
}: {
  icon?: IconName;
  left?: ReactNode;
  title: string;
  sub?: string;
  onPress?: () => void;
  quiet?: boolean;
  top?: boolean;
  chevron?: boolean;
  accessibilityRole?: 'button' | 'link';
}) {
  const styles = useStyles();
  const theme = useTheme();
  const body = (
    <>
      {icon && <Icon name={icon} size={24} color={quiet ? theme.text.muted : undefined} />}
      {left}
      <View style={styles.grow}>
        <Text variant="lead" weight="semibold" color={quiet ? 'muted' : 'ink'}>
          {title}
        </Text>
        {sub && (
          <Text variant="small" color="muted" numberOfLines={1}>
            {sub}
          </Text>
        )}
      </View>
      {onPress && chevron && !quiet && <Icon name="chevron" size={20} color={theme.text.muted} />}
    </>
  );
  const style = [styles.navRow, top && styles.navRowTop];
  if (!onPress) return <View style={style}>{body}</View>;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={sub ? `${title}. ${sub}` : title}
      style={({ pressed }) => [...style, pressed && { backgroundColor: theme.tint.pressed }]}
    >
      {body}
    </Pressable>
  );
}

/** A square-ish glass action (mock-up `action_tile`): icon over a short label. Four to a row. */
export function ActionTile({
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
      accessibilityLabel={label}
      style={({ pressed }) => [styles.actionTile, pressed && styles.pressed]}
    >
      <Icon name={icon} size={22} />
      <Text variant="caption" weight="semibold" numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

/** A quiet hint on glass (mock-up `hint`): an accent icon and one short bold line. */
export function HintPill({ icon = 'history', children }: { icon?: IconName; children: string }) {
  const styles = useStyles();
  const stage = useStage();
  return (
    <View style={styles.hint}>
      <Icon name={icon} size={16} color={stage.accent} />
      <Text variant="small" weight="semibold">
        {children}
      </Text>
    </View>
  );
}

/**
 * A stamp (mock-up `stamp`): a tilted, outlined accent label that lands with a thump. Under
 * reduced motion it fades in flat.
 */
export function Stamp({ label }: { label: string }) {
  const styles = useStyles();
  const stage = useStage();
  const reduced = useReducedMotion();
  const scale = useSharedValue(reduced ? 1 : 1.6);
  const opacity = useSharedValue(0);
  useEffect(() => {
    opacity.set(withTiming(1, { duration: duration.small }));
    if (!reduced) scale.set(withSpring(1, springConfig));
  }, [opacity, scale, reduced]);
  const style = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ rotate: reduced ? '0deg' : '-8deg' }, { scale: scale.get() }],
  }));
  return (
    <Animated.View style={[styles.stamp, { borderColor: stage.accent }, style]}>
      <Text variant="display" size="sm" numberOfLines={1} style={{ color: stage.accent }}>
        {label}
      </Text>
    </Animated.View>
  );
}

const useStyles = makeStyles((t) => ({
  grow: { flex: 1 },
  caps: { textTransform: 'uppercase' },
  pressed: { opacity: 0.8 },
  titleBlock: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.snug + spacing['2xs'],
  },
  bar: { zIndex: 2 },
  barShadow: {
    boxShadow: [{ offsetX: 0, offsetY: spacing.xs, blurRadius: spacing.lg, color: t.shadow.bar }],
  },
  topRow: {
    height: layout.topBar,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
  },
  topLogo: {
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
  sectionTitle: { paddingHorizontal: spacing.md, paddingTop: spacing.sm },
  note: {
    ...panel(t),
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm + spacing['2xs'],
    paddingVertical: spacing.sm + spacing['2xs'],
    paddingHorizontal: spacing.snug + spacing['2xs'],
    borderRadius: radius.box,
    borderLeftWidth: 3,
  },
  noteQuiet: { borderLeftWidth: 0 },
  barRow: {
    height: T.topBar,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingLeft: spacing.snug,
    paddingRight: spacing.md,
  },
  brand: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  bell: {
    width: layout.minTouchTarget,
    height: layout.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellDot: {
    position: 'absolute',
    right: 9,
    top: 9,
    width: DOT,
    height: DOT,
    borderRadius: DOT / 2,
    borderWidth: 2,
    borderColor: t.ground,
    backgroundColor: colors.action,
  },
  tiles: {
    gap: spacing.snug + spacing['2xs'],
    paddingHorizontal: spacing.md,
    paddingTop: spacing['2xs'],
    paddingBottom: spacing.sm,
  },
  tile: { width: T.tile + spacing.md, alignItems: 'center', gap: spacing.xs },
  tileRing: {
    width: T.tile,
    height: T.tile,
    // A rounded square, like the face inside it. A round ring let the face's corners poke out.
    // The face uses the next radius down, so the two curves stay concentric across the ring's width.
    borderRadius: radius.box,
    padding: T.tileRing,
  },
  tileRingQuiet: { backgroundColor: t.stage.ring },
  tileFace: {
    flex: 1,
    borderRadius: radius.control,
    borderWidth: 2,
    borderColor: t.ground,
    backgroundColor: t.stage.tile,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lock: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: T.tileBadge,
    height: T.tileBadge,
    borderRadius: T.tileBadge / 2,
    borderWidth: 2,
    borderColor: t.ground,
    backgroundColor: t.stage.tile,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ticket: { flexDirection: 'row' },
  ticketMain: {
    flex: 1,
    minHeight: T.ticket,
    justifyContent: 'center',
    paddingVertical: spacing.sm + spacing['2xs'],
    paddingHorizontal: spacing.md,
    gap: spacing['2xs'],
  },
  ticketTitle: { textTransform: 'uppercase' },
  stubSlot: { width: T.ticketStub },
  stub: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderLeftWidth: 2,
    borderStyle: 'dashed',
    borderColor: t.stage.panelEdge,
    transformOrigin: 'left bottom',
  },
  // Over the torn edge's slot and reaching left past it: the stamp is wider than the stub, so it
  // crosses the tear line instead of wrapping.
  stampSpot: {
    position: 'absolute',
    top: spacing.none,
    bottom: spacing.none,
    right: spacing.xs,
    left: spacing.none - spacing.xl,
    justifyContent: 'center',
    alignItems: 'flex-end',
  },
  fab: {
    position: 'absolute',
    right: spacing.md,
    bottom: 0,
    width: T.fab,
    height: T.fab,
    borderRadius: T.fab / 2,
    backgroundColor: colors.action,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: [
      { offsetX: 0, offsetY: 1, blurRadius: 0, color: alpha(colors.white, 0.28), inset: true },
      { offsetX: 0, offsetY: spacing.sm, blurRadius: spacing.lg, color: alpha(colors.action, 0.4) },
    ],
  },
  fabPressed: { transform: [{ scale: press.scale }] },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.snug,
    minHeight: layout.minTouchTarget + spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.snug,
  },
  navRowTop: { borderTopWidth: 1, borderTopColor: t.hairline },
  actionTile: {
    ...panel(t),
    flex: 1,
    height: T.actionTile,
    borderRadius: radius.box,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  hint: {
    ...panel(t),
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    gap: spacing.sm,
    minHeight: layout.pill.info + spacing.tight,
    paddingHorizontal: spacing.snug + spacing['2xs'],
    borderRadius: radius.tag,
  },
  stamp: {
    alignSelf: 'flex-start',
    borderWidth: 3,
    borderRadius: radius.tag,
    paddingHorizontal: spacing.sm,
  },
}));
