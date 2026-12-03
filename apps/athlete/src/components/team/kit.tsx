import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { layout, radius, spacing } from '@team-impact/ui-tokens';
import {
  chrome,
  Icon,
  LitEdge,
  makeStyles,
  panel,
  RingAvatar,
  Text,
  useStage,
  useTheme,
  type IconName,
} from '@/ui';

/**
 * Composites for the Team, Child and Communities screens (mock-ups HfTeam*, HfChild,
 * HfCommunit*), built from the foundation primitives and theme only.
 */

const T = layout.app;
/** Roster avatar (mock-up `person`, 44). */
const PERSON = layout.avatar.md;
/** Coach tool tile height (mock-up `tool`). */
const TOOL = T.actionTile + spacing.sm;
/** Room left under a screen's content for a pinned footer (button plus its padding). */
export const FOOTER_ROOM = layout.buttonHeight.md + spacing.xl + spacing.md;

/**
 * The pinned glass top bar of a pushed screen (mock-up `topbar`): a back chevron (or a close cross)
 * with the page it returns to, an optional action on the right, and the lit line along the bottom.
 * Pass it to `Screen bar=`; the screen then draws its own `TitleBlock`.
 */
export function PageBar({
  label,
  close,
  right,
}: {
  label?: string;
  /** Draw a cross instead of the back chevron (a modal form). */
  close?: boolean;
  right?: ReactNode;
}) {
  const styles = useStyles();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[chrome(theme, 'bar'), styles.barShadow, { paddingTop: insets.top }]}>
      <View style={styles.bar}>
        <Pressable
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel={
            close ? 'Close' : label && label !== 'Back' ? `Back to ${label}` : 'Back'
          }
          hitSlop={spacing.xs}
          style={({ pressed }) => [styles.back, pressed && styles.pressed]}
        >
          <Icon name={close ? 'close' : 'back'} size={26} />
          {!close && label && <Text variant="title">{label}</Text>}
        </Pressable>
        <View style={styles.grow} />
        {right}
      </View>
      <LitEdge />
    </View>
  );
}

/**
 * A big ringed initial (mock-up `crest` at 56 and up): `RingAvatar` keeps avatar-sized initials, so
 * a large one draws its letters in the bigger jersey numeral. A photo goes through `RingAvatar`.
 */
export function Crest({
  name,
  uri,
  lead,
  size,
}: {
  name: string;
  uri?: string | null;
  lead?: boolean;
  size: number;
}) {
  const styles = useStyles();
  const stage = useStage();
  if (uri) return <RingAvatar name={name} uri={uri} lead={lead} size={size} />;
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={name}
      style={[
        styles.crest,
        { width: size, height: size, borderRadius: size / 2 },
        lead && { borderColor: stage.accent },
      ]}
    >
      <Text
        variant="numeral"
        size={size >= T.fab ? 'md' : 'xs'}
        accessibilityElementsHidden
        importantForAccessibility="no"
      >
        {letters}
      </Text>
    </View>
  );
}

/** A coach tool (mock-up `tool`): a glass tile with an accent icon over its label. Three to a row. */
export function ToolTile({
  icon,
  label,
  onPress,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
}) {
  const styles = useStyles();
  const stage = useStage();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.tool, pressed && styles.pressed]}
    >
      <Icon name={icon} size={26} color={stage.accent} />
      <Text variant="label" weight="semibold" numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * One person in a full-width list (mock-up `person`): ring avatar, name, a muted line, extra lines
 * under it, and controls on the right. Only the name block opens the profile, so it never nests
 * the buttons beside it. Rows after the first get a hairline on top.
 */
export function PersonLine({
  name,
  uri,
  lead,
  detail,
  children,
  right,
  onPress,
  top = true,
  size = PERSON,
  gutter = true,
}: {
  name: string;
  uri?: string | null;
  /** Accent ring: a coach, or a child (the mock-up rings both). */
  lead?: boolean;
  detail?: string;
  children?: ReactNode;
  right?: ReactNode;
  onPress?: () => void;
  top?: boolean;
  size?: number;
  /** Side padding: off inside a panel that already has it. */
  gutter?: boolean;
}) {
  const styles = useStyles();
  const who = (
    <>
      {size > PERSON ? (
        <Crest name={name} uri={uri} lead={lead} size={size} />
      ) : (
        <RingAvatar name={name} uri={uri} lead={lead} size={size} />
      )}
      <View style={styles.grow}>
        <Text variant="lead" weight="semibold" numberOfLines={1}>
          {name}
        </Text>
        {detail && (
          <Text variant="small" color="muted">
            {detail}
          </Text>
        )}
        {children}
      </View>
    </>
  );
  return (
    <View style={[styles.person, gutter ? styles.gutter : styles.flush, top && styles.hairline]}>
      {onPress ? (
        <Pressable
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={`Open ${name}’s profile`}
          style={({ pressed }) => [styles.who, pressed && styles.pressed]}
        >
          {who}
        </Pressable>
      ) : (
        <View style={styles.who}>{who}</View>
      )}
      {right}
    </View>
  );
}

/**
 * A section title in the display face (mock-up `h2`): "Make a *new code*", "Team *colour*". The
 * `accent` words (the end of the title) take the stage accent.
 */
export function SectionTitle({ title, accent }: { title: string; accent?: string }) {
  const styles = useStyles();
  const stage = useStage();
  const cut = accent && title.endsWith(accent) ? title.length - accent.length : title.length;
  return (
    <Text variant="display" size="sm" accessibilityRole="header" style={styles.gutter}>
      {title.slice(0, cut)}
      {cut < title.length && (
        <Text variant="display" size="sm" accessibilityRole="none" style={{ color: stage.accent }}>
          {title.slice(cut)}
        </Text>
      )}
    </Text>
  );
}

export type NoteTone = 'neutral' | 'good' | 'warn';

/**
 * A short status line on glass (mock-up `note`): an icon and one line, with a coloured edge on the
 * left when it says something happened (good) or is waiting (warn).
 */
export function Note({
  icon,
  tone = 'neutral',
  children,
}: {
  icon: IconName;
  tone?: NoteTone;
  children: ReactNode;
}) {
  const styles = useStyles();
  const theme = useTheme();
  const color =
    tone === 'good' ? theme.stage.good : tone === 'warn' ? theme.stage.warn : theme.text.muted;
  return (
    <View
      accessibilityRole={tone === 'neutral' ? undefined : 'alert'}
      style={[styles.note, tone !== 'neutral' && { borderLeftColor: color }]}
    >
      <Icon name={icon} size={20} color={color} />
      <Text variant="label" weight="semibold" style={styles.grow}>
        {children}
      </Text>
    </View>
  );
}

/**
 * Underlined tabs (mock-up `tabs`): Posts / Events / Members on a community. The active tab is ink
 * with an accent bar; the rest muted. Full width, a hairline under the row.
 */
export function UnderlineTabs<V extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: V; label: string }[];
  value: V;
  onChange: (v: V) => void;
  label: string;
}) {
  const styles = useStyles();
  const stage = useStage();
  return (
    <View accessibilityRole="tablist" accessibilityLabel={label} style={styles.tabs}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            style={styles.tab}
          >
            <Text variant="body" weight="semibold" color={on ? 'ink' : 'muted'}>
              {o.label}
            </Text>
            <View style={[styles.tabBar, on && { backgroundColor: stage.accent }]} />
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * A small pill-shaped action in a row (mock-up `chip`): Join, Ask to join; `done` inverts it with a
 * check (Requested) and makes it inert.
 */
export function RowChip({
  label,
  done,
  disabled,
  onPress,
  accessibilityLabel,
}: {
  label: string;
  done?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  const styles = useStyles();
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={done || disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!(done || disabled), selected: !!done }}
      style={({ pressed }) => [
        styles.chip,
        done ? styles.chipOn : styles.chipOff,
        pressed && styles.pressed,
        disabled && !done && { opacity: theme.disabledOpacity },
      ]}
    >
      {done && <Icon name="check" size={16} color={theme.ground} strokeWidth={2.4} />}
      <Text variant="label" weight="semibold" style={done ? styles.onInverse : undefined}>
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * The pinned action bar at the bottom of a form (mock-up `footer`): glass, a hairline on top and a
 * shadow up over the content. Pass it as `Screen floating=` and leave `FOOTER_ROOM` under the form.
 */
export function PinnedFooter({ children }: { children: ReactNode }) {
  const styles = useStyles();
  const theme = useTheme();
  return (
    <View style={[styles.footer, chrome(theme, 'bar')]}>
      <View style={styles.footerInner}>{children}</View>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  grow: { flex: 1, gap: spacing['2xs'] },
  pressed: { opacity: 0.8 },
  gutter: { paddingHorizontal: spacing.md },
  hairline: { borderTopWidth: 1, borderTopColor: t.hairline },
  flush: { paddingVertical: spacing.xs },
  bar: {
    height: T.topBar + spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
  },
  barShadow: {
    boxShadow: [{ offsetX: 0, offsetY: spacing.xs, blurRadius: spacing.lg, color: t.shadow.bar }],
  },
  back: {
    minHeight: layout.minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingRight: spacing.sm,
  },
  crest: {
    borderWidth: 2,
    borderColor: t.stage.avatarRing,
    backgroundColor: t.stage.tile,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tool: {
    ...panel(t),
    flex: 1,
    height: TOOL,
    borderRadius: radius.box,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.tight,
    paddingHorizontal: spacing.xs,
  },
  person: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.snug,
    paddingVertical: spacing.snug,
  },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.snug },
  note: {
    ...panel(t),
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.snug,
    paddingVertical: spacing.snug,
    paddingHorizontal: spacing.md,
    borderRadius: radius.box,
    borderLeftWidth: 3,
  },
  tabs: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: t.hairline,
  },
  tab: {
    flex: 1,
    minHeight: layout.chipHeight + spacing.tight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabBar: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    bottom: -1,
    height: 3,
    backgroundColor: 'transparent',
  },
  chip: {
    minHeight: layout.chipHeight,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.tight,
    paddingHorizontal: spacing.md,
    borderRadius: radius.control,
    borderWidth: 1,
  },
  chipOn: { backgroundColor: t.text.primary, borderColor: t.text.primary },
  chipOff: { borderColor: t.stage.panelEdge },
  onInverse: { color: t.ground },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopWidth: 1,
    borderTopColor: t.hairline,
    boxShadow: [{ offsetX: 0, offsetY: -spacing.xs, blurRadius: spacing.lg, color: t.shadow.bar }],
  },
  footerInner: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.snug,
    paddingBottom: spacing.md,
  },
}));
