import { Redirect } from 'expo-router';
import { Tabs, type BottomTabBarProps } from 'expo-router/js-tabs';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { api } from '@/api';
import { useRole } from '@/navigation/role';
import { usePushRegistration, usePushTaps } from '@/notifications/push';
import { TABS_BY_ROLE, type TabName } from '@/navigation/tabs';
import { BottomChrome, useTabBarHidden } from '@/components/ui';
import { alpha, layout, radius, spacing } from '@team-impact/ui-tokens';
import {
  chrome,
  gradient,
  haptics,
  Icon,
  LitEdge,
  makeStyles,
  Text,
  useLightTeam,
  useTheme,
  type IconName,
} from '@/ui';

// Every tab in the app, in tab-bar order. Each role only sees the ones TABS_BY_ROLE allows.
const ALL_TABS: { name: TabName; title: string; icon: IconName }[] = [
  { name: 'home', title: 'Home', icon: 'home' },
  { name: 'events', title: 'Events', icon: 'calendar' },
  { name: 'team', title: 'Team', icon: 'people' },
  { name: 'child', title: 'Child', icon: 'child' }, // parent only: the wireframe labels it with the child's name
  { name: 'card', title: 'Card', icon: 'card' },
  { name: 'review', title: 'Review', icon: 'flip' },
  { name: 'lists', title: 'Lists', icon: 'list' },
  { name: 'me', title: 'Me', icon: 'person' },
];

/** The signed-in tab bar. `(app)` is a group, so its screens keep clean URLs like /home. */
export default function AppTabs() {
  const theme = useTheme();
  const { role, me, ready } = useRole();
  const mustAcceptTerms = useMustAcceptTerms(me?.id ?? role);
  // Past sign-in, onboarding and the terms: now ask for push and register this phone, and let a
  // tapped push open what it's about.
  const inApp = ready && !!role && mustAcceptTerms === false;
  usePushRegistration(inApp ? (me?.id ?? role) : null);
  usePushTaps(inApp);
  // Signing out forgets the team's light, so the next person starts on the action red.
  useLightTeam(ready && !role ? null : undefined);
  if (!ready) return null; // still asking the API whether there's a session
  if (!role) return <Redirect href="/welcome" />; // not signed in → back to the landing page
  if (mustAcceptTerms === null) return null; // still asking whether the terms changed
  // The legal text changed since they last agreed: nothing else until they accept it (TI-107).
  if (mustAcceptTerms) return <Redirect href="/terms-update" />;

  const allowed = TABS_BY_ROLE[role] ?? [];
  return (
    <BottomChrome.Provider value={TAB_BAR_CLEARANCE}>
      <Tabs
        tabBar={(props) => <FloatingTabBar {...props} />}
        screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: theme.ground } }}
      >
        {ALL_TABS.map((tab) => (
          // guard={false} hides the tab AND blocks its URL for this role.
          <Tabs.Protected key={tab.name} guard={allowed.includes(tab.name)}>
            <Tabs.Screen name={tab.name} options={{ title: tab.title }} />
          </Tabs.Protected>
        ))}
      </Tabs>
    </BottomChrome.Provider>
  );
}

const ICON: Record<string, IconName> = Object.fromEntries(ALL_TABS.map((t) => [t.name, t.icon]));

/**
 * The floating tab bar: a glass bar (blurred on web only, a near-opaque wash on native) with a lit
 * top edge and a shadow, over a scrim that fades the screen into the ground so content never peeks
 * around it. The current tab carries a short accent bar (mock-up `tabbar`). It steps aside while a
 * flow screen with a pinned footer is focused (`useHideTabBar`, which `Screen footer=` calls).
 */
function FloatingTabBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const styles = useStyles();
  const theme = useTheme();
  const hidden = useTabBarHidden();
  const accent = theme.stage.accent;
  if (hidden) return null;
  return (
    <View style={styles.dock} pointerEvents="box-none">
      <View style={styles.scrim} pointerEvents="none" />
      <View
        accessibilityRole="tablist"
        style={[styles.bar, chrome(theme), { marginBottom: spacing.md + insets.bottom }]}
      >
        <View style={styles.edge}>
          <LitEdge />
        </View>
        {state.routes.map((route, i) => {
          const on = state.index === i;
          const title = descriptors[route.key]?.options.title ?? route.name;
          const color = on ? theme.text.primary : theme.text.muted;
          return (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityLabel={title}
              accessibilityState={{ selected: on }}
              style={styles.item}
              onPress={() => {
                const e = emitter.emit({
                  type: 'tabPress',
                  target: route.key,
                  canPreventDefault: true,
                });
                if (on || e.defaultPrevented) return;
                haptics.select();
                // SDK 58: the bar navigates by route key, as Expo's own tab bar does.
                navigateToTab(route.key);
              }}
            >
              <Icon name={ICON[route.name] ?? 'home'} size={24} color={color} />
              <Text variant="caption" weight="semibold" style={{ color }}>
                {title}
              </Text>
              <View style={[styles.mark, on && { backgroundColor: accent }]} />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const SIDE = 12;
const SCRIM = 170;
const MARK = { width: 18, height: 3 };
/** Room a scrolling screen leaves at its end so its last row clears the floating bar. */
const TAB_BAR_CLEARANCE = layout.tabBar + spacing.md + spacing.md;

const useStyles = makeStyles((t) => ({
  dock: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  scrim: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: SCRIM,
    ...gradient(
      `linear-gradient(180deg, ${alpha(t.ground, 0)} 0%, ${alpha(t.ground, 0.6)} 38%, ${alpha(t.ground, 0.96)} 58%, ${t.ground} 100%)`,
    ),
  },
  bar: {
    marginHorizontal: SIDE,
    height: layout.tabBar,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    borderRadius: radius.box,
    borderWidth: 1,
    borderColor: t.stage.panelEdge,
    overflow: 'hidden',
    boxShadow: [{ offsetX: 0, offsetY: spacing.snug, blurRadius: spacing.xl, color: t.shadow.bar }],
  },
  edge: { position: 'absolute', left: 0, right: 0, top: 0 },
  item: {
    flex: 1,
    minHeight: layout.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing['2xs'],
  },
  mark: { ...MARK, borderRadius: radius.tag },
}));

/**
 * Asks the API, once per signed-in account, whether the terms changed since they accepted them.
 * Null while asking. If the API can't say (offline, or an older mock), the app carries on: the
 * API still refuses a stale version where one is sent.
 */
function useMustAcceptTerms(account: string | null): boolean | null {
  const [answer, setAnswer] = useState<{ account: string; must: boolean } | null>(null);
  useEffect(() => {
    if (!account) return;
    let live = true;
    api.termsStatus().then(
      (status) => live && setAnswer({ account, must: status.mustAccept }),
      () => live && setAnswer({ account, must: false }),
    );
    return () => {
      live = false;
    };
  }, [account]);
  return answer && answer.account === account ? answer.must : null;
}
