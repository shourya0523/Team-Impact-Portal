import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { layout, radius, spacing } from '@team-impact/ui-tokens';
import { Icon, makeStyles, panel, RingAvatar, Text, useStage, type IconName } from '@/ui';

/**
 * Composites for the Team, Child and Communities screens (mock-ups HfTeam*, HfChild,
 * HfCommunit*), built from the foundation primitives and theme only.
 */

const T = layout.app;
/** Roster avatar (mock-up `person`, 44). */
const PERSON = layout.avatar.md;
/** Coach tool tile height (mock-up `tool`). */
const TOOL = T.actionTile + spacing.sm;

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
      <RingAvatar name={name} uri={uri} lead={lead} size={size} />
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

const useStyles = makeStyles((t) => ({
  grow: { flex: 1, gap: spacing['2xs'] },
  pressed: { opacity: 0.8 },
  gutter: { paddingHorizontal: spacing.md },
  hairline: { borderTopWidth: 1, borderTopColor: t.hairline },
  flush: { paddingVertical: spacing.xs },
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
}));
