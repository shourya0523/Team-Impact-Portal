import { router, type Href } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { layout, spacing } from '@team-impact/ui-tokens';
import { chrome, Icon, LitEdge, makeStyles, Text, useTheme } from '@/ui';

/**
 * Chrome for the feed and events screens (mock-up `topbar` and `footer`). Shared foundation pieces
 * draw the stage; these only add the pinned back/close bar and the form's action area.
 */

/** Leave the screen: back if there is somewhere to go back to, otherwise to `fallback`. */
export const leave = (fallback: Href) => () =>
  router.canGoBack() ? router.back() : router.replace(fallback);

/**
 * The pinned top bar (mock-up `topbar`): glass chrome with a lit line along its bottom edge. `back`
 * names the screen it returns to ("Home", "Events"); `close` draws an X instead (a form you can
 * abandon). Pass it as `Screen`'s `bar`, then draw the title block as the first child.
 */
export function TopBar({
  back,
  close,
  fallback,
  right,
}: {
  back?: string;
  close?: boolean;
  /** Where Back goes when the screen was opened directly (a deep link or a reload). */
  fallback: Href;
  right?: ReactNode;
}) {
  const styles = useStyles();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bar, chrome(theme, 'bar'), { paddingTop: insets.top }]}>
      <View style={styles.row}>
        <Pressable
          onPress={leave(fallback)}
          accessibilityRole="button"
          accessibilityLabel={close ? 'Close' : `Back to ${back ?? 'the last screen'}`}
          hitSlop={spacing.xs}
          style={({ pressed }) => [styles.back, pressed && styles.pressed]}
        >
          <Icon name={close ? 'close' : 'back'} size={26} strokeWidth={2.2} />
          {!close && back ? (
            <Text variant="title" weight="semibold">
              {back}
            </Text>
          ) : null}
        </Pressable>
        <View style={styles.grow} />
        {right}
      </View>
      <LitEdge />
    </View>
  );
}

/**
 * A form's actions (mock-up `footer`): the main button, then any second one, under a hairline. The
 * floating tab bar and its scrim own the bottom of every tab screen, so this sits at the end of
 * the form rather than pinned over it.
 */
export function FormActions({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return <View style={styles.actions}>{children}</View>;
}

const useStyles = makeStyles((t) => ({
  bar: {
    zIndex: 2,
    boxShadow: [{ offsetX: 0, offsetY: spacing.xs, blurRadius: spacing.lg, color: t.shadow.bar }],
  },
  row: {
    height: layout.topBar,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
  },
  back: {
    minHeight: layout.minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing['2xs'],
    paddingRight: spacing.sm,
  },
  grow: { flex: 1 },
  pressed: { opacity: 0.7 },
  actions: {
    gap: spacing.sm + spacing['2xs'],
    paddingHorizontal: spacing.md,
    paddingTop: spacing.snug,
    marginTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: t.stage.panelEdge,
  },
}));
