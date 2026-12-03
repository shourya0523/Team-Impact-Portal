import { router } from 'expo-router';
import { useEffect, type ReactNode } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { alpha, colors, duration, layout, press, radius, spacing } from '@team-impact/ui-tokens';
import {
  chrome,
  gradient,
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
/** The unread dot on the bell. */
const DOT = 10;

/** "MY CARD" with one word in the accent: `accent` names the word (case-insensitive). */
export function AccentTitle({
  title,
  accent,
  size = 'xl',
}: {
  title: string;
  accent?: string;
  size?: 'xl' | 'lg' | 'md';
}) {
  const stage = useStage();
  const words = title.split(' ');
  return (
    <Text variant="display" size={size} numberOfLines={2}>
      {words.map((w, i) => (
        <Text
          key={`${i}-${w}`}
          variant="display"
          size={size}
          accessibilityRole="none"
          style={
            accent && w.toLowerCase() === accent.toLowerCase() ? { color: stage.accent } : null
          }
        >
          {i > 0 ? ' ' : ''}
          {w}
        </Text>
      ))}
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
  accent?: string;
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

/** Bell (with an unread dot) as the top bar draws it: no box, just the glyph. */
export function BellButton({ dot, onPress }: { dot?: boolean; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={dot ? 'Notifications, new' : 'Notifications'}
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
  unread?: boolean;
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
        <BellButton dot={unread} onPress={() => router.push('/home/notifications')} />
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

/** The plain back bar (mock-up `backbar`): a back chevron and the page's name, no surface. */
export function BackBar({ title, right }: { title?: string; right?: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.backBar}>
      <Pressable
        onPress={() => router.back()}
        accessibilityRole="button"
        accessibilityLabel="Back"
        style={({ pressed }) => [styles.bell, pressed && styles.pressed]}
      >
        <Icon name="back" size={24} />
      </Pressable>
      {title && (
        <Text variant="title" numberOfLines={1} style={styles.grow}>
          {title}
        </Text>
      )}
      {right}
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

/** Community shortcuts (mock-up `tiles`): square glass tiles inside a ring, a lock when private. */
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
          accessibilityLabel={x.locked ? `${x.label}, private` : x.label}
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
}: {
  eyebrow: string;
  home?: string;
  away?: string;
  /** Used instead of home/away for anything that isn't a match. */
  title?: string;
  stub?: { label: string; value: string };
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  const styles = useStyles();
  const stage = useStage();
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
      <View style={styles.stub}>
        <Text variant="caption" weight="semibold" color="secondary" style={styles.caps}>
          {stub.label}
        </Text>
        <Text variant="numeral" size="ticket">
          {stub.value}
        </Text>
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

/** A full-width row that opens a page (mock-up `nav_row`): icon, title, a line under it, chevron. */
export function NavRow({
  icon,
  title,
  sub,
  onPress,
}: {
  icon: IconName;
  title: string;
  sub?: string;
  onPress: () => void;
}) {
  const styles = useStyles();
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={sub ? `${title}. ${sub}` : title}
      style={({ pressed }) => [styles.navRow, pressed && { backgroundColor: theme.tint.pressed }]}
    >
      <Icon name={icon} size={24} />
      <View style={styles.grow}>
        <Text variant="lead" weight="semibold">
          {title}
        </Text>
        {sub && (
          <Text variant="small" color="muted" numberOfLines={1}>
            {sub}
          </Text>
        )}
      </View>
      <Icon name="chevron" size={20} color={theme.text.muted} />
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
      <Text variant="display" size="sm" style={{ color: stage.accent }}>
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
  backBar: {
    height: T.topBar,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.xs,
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
    borderRadius: T.tile / 2,
    padding: T.tileRing,
  },
  tileRingQuiet: { backgroundColor: t.stage.ring },
  tileFace: {
    flex: 1,
    borderRadius: radius.box,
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
  stub: {
    width: T.ticketStub,
    alignItems: 'center',
    justifyContent: 'center',
    borderLeftWidth: 2,
    borderStyle: 'dashed',
    borderColor: t.stage.panelEdge,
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
    borderTopWidth: 1,
    borderTopColor: t.hairline,
  },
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
