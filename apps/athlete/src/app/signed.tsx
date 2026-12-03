import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { ScrollView, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, duration, radius, spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { shortDate } from '@/components/format';
import { Progress } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { useRole } from '@/navigation/role';
import { firstTab } from '@/navigation/tabs';
import {
  Button,
  FadeSlideIn,
  TeamAvatar,
  Text,
  springConfig,
  timing,
  useReducedMotion,
  makeStyles,
} from '@/ui';

const STAMP_BORDER = 6;
/** The stamp drops in large, then settles flat (Signing Day v2: no tilt). */
const STAMP_FROM = { scale: 2.2, rotate: 0 };
const STAMP_REST = 0;

/**
 * The SIGNED stamp: lands with the earned-moment spring. Under reduced motion there is no stamp
 * movement at all, only a fade.
 */
function Stamp({ date }: { date: string }) {
  const styles = useStyles();
  const reduced = useReducedMotion();
  const land = useSharedValue(0);
  const fade = useSharedValue(0);
  useEffect(() => {
    fade.value = withTiming(1, reduced ? timing.screen : timing.small);
    land.value = reduced ? 1 : withSpring(1, springConfig);
  }, [reduced, fade, land]);
  const style = useAnimatedStyle(() => {
    const scale = STAMP_FROM.scale + (1 - STAMP_FROM.scale) * land.value;
    const rotate = STAMP_FROM.rotate + (STAMP_REST - STAMP_FROM.rotate) * land.value;
    return {
      opacity: fade.value,
      transform: reduced
        ? [{ rotate: `${STAMP_REST}deg` }]
        : [{ scale }, { rotate: `${rotate}deg` }],
    };
  });
  return (
    <Animated.View style={[styles.stamp, style]} accessible accessibilityLabel={`Signed, ${date}`}>
      <Text variant="display" size="xl" color="ink" accessibilityRole="none">
        Signed
      </Text>
      <Text variant="eyebrow" color="ink">
        {date}
      </Text>
    </Animated.View>
  );
}

/**
 * "/signed": you're on the team. QR joins land here at once; join requests land here when the
 * pending screen sees the coach's approval. `?teamId=` names the team (else the newest one).
 */
export default function Signed() {
  const styles = useStyles();
  const params = useLocalSearchParams<{ teamId?: string; teamName?: string }>();
  const { role, me } = useRole();
  const insets = useSafeAreaInsets();
  const teamId = params.teamId || me?.teamIds.at(-1) || null;
  const roster = useApi(
    () => (teamId ? api.roster(teamId).then((r) => r.team) : Promise.resolve(null)),
    [teamId],
  );
  const team = roster.state.status === 'ready' ? roster.state.data : null;
  const teamLabel = team ? `${team.college.name.split(' ')[0]} ${team.name}` : params.teamName;
  const date = shortDate(new Date().toISOString()).toUpperCase();
  const first = me?.firstName;
  // What's next, by role (the mockup's Signed board).
  const welcome =
    role === 'athlete'
      ? `You’re on the roster${first ? `, ${first}` : ''}. Next up: build your Impact Card.`
      : role === 'parent'
        ? 'You’re on the team with your child. Say hi to the roster and see what’s coming up.'
        : role === 'teen'
          ? `You’re on the team${first ? `, ${first}` : ''}. Post to your team and say hi.`
          : 'You’re on the roster. The team feed, roster and events are open to you now.';

  const next = () => {
    if (!role) return router.replace('/sign-up');
    router.replace(firstTab(role));
  };

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ headerShown: false, title: 'Signed' }} />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + spacing.lg, paddingBottom: insets.bottom + spacing.lg },
        ]}
      >
        <Progress step={3} total={3} />
        <View style={styles.hero}>
          <Stamp date={date} />
          <FadeSlideIn delay={duration.stamp}>
            <View style={styles.welcome}>
              {team && <TeamAvatar name={team.name} teamColor={team.color} size="lg" />}
              <Text variant="display" size="lg" color="ink" style={styles.center}>
                {teamLabel ? `Welcome to ${teamLabel}` : 'Welcome to the team'}
              </Text>
              <Text color="secondary" style={styles.center}>
                {welcome}
              </Text>
              {roster.state.status === 'error' && (
                <Text weight="semibold" color="ink" accessibilityRole="alert">
                  Couldn’t load the team: {roster.state.error.message}
                </Text>
              )}
            </View>
          </FadeSlideIn>
        </View>
        <FadeSlideIn delay={duration.stamp}>
          <View style={styles.actions}>
            {role === 'athlete' && (
              <Button
                label="Make your Impact Card"
                variant="primary"
                size="lg"
                onPress={() => router.replace('/card')}
              />
            )}
            {role === 'parent' && (
              <Button
                label="Set up your child’s profile"
                variant="primary"
                size="lg"
                onPress={() => router.replace('/child')}
              />
            )}
            <Button
              label="Enter the app"
              variant={role === 'athlete' || role === 'parent' ? 'ghost' : 'secondary'}
              size="lg"
              onPress={next}
            />
          </View>
        </FadeSlideIn>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  screen: { flex: 1, backgroundColor: t.ground },
  content: { flexGrow: 1, paddingHorizontal: spacing.lg, gap: spacing.lg },
  hero: {
    flexGrow: 1,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing['2xl'],
  },
  stamp: {
    borderWidth: STAMP_BORDER,
    borderColor: colors.white,
    borderRadius: radius.box,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.sm,
    alignItems: 'center',
  },
  welcome: { alignItems: 'center', gap: spacing.sm },
  center: { textAlign: 'center' },
  actions: { gap: spacing.sm },
}));
