import { router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { duration, radius, spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { describeError } from '@/api/errors';
import { shortDate } from '@/components/format';
import { BrandRow, Col, FlowTitle, StepBars, useTone } from '@/components/start/kit';
import { useApi } from '@/hooks/useApi';
import { useRole } from '@/navigation/role';
import { firstTab } from '@/navigation/tabs';
import { monogram } from '@/theme';
import {
  Button,
  FadeSlideIn,
  Icon,
  makeStyles,
  RingAvatar,
  springConfig,
  Text,
  timing,
  useLightTeam,
  useReducedMotion,
} from '@/ui';
import { Screen } from '@/components/ui';
import { StatusNote } from '@/components/stage';

/** The stamp drops in large, then settles flat (Signing Day: no tilt). */
const STAMP_FROM = 2.2;
const CREST = 84;

/**
 * The SIGNED stamp (mock-up `stamp`): an inked double rule on glass, "OFFICIAL" between stars,
 * SIGNED, a ruled line, the date and the team. It lands with the earned-moment spring; under reduced
 * motion it only fades in.
 */
function Stamp({ date, team }: { date: string; team?: string }) {
  const styles = useStyles();
  const tone = useTone('navy');
  const reduced = useReducedMotion();
  const land = useSharedValue(0);
  const fade = useSharedValue(0);
  useEffect(() => {
    fade.value = withTiming(1, reduced ? timing.screen : timing.small);
    land.value = reduced ? 1 : withSpring(1, springConfig);
  }, [reduced, fade, land]);
  const style = useAnimatedStyle(() => ({
    opacity: fade.value,
    transform: reduced ? [] : [{ scale: STAMP_FROM + (1 - STAMP_FROM) * land.value }],
  }));
  const ink = { color: tone.accent };
  return (
    <Animated.View
      style={[styles.stamp, { borderColor: tone.accent }, style]}
      accessible
      accessibilityLabel={`Official. Signed, ${date}${team ? `, ${team}` : ''}`}
    >
      <View style={[styles.stampInner, { borderColor: tone.accent }]}>
        <View style={styles.official}>
          <Icon name="star" size={16} color={tone.accent} filled />
          <Text variant="eyebrow" style={[ink, styles.wide]}>
            Official
          </Text>
          <Icon name="star" size={16} color={tone.accent} filled />
        </View>
        <Text variant="display" size="xxl" accessibilityRole="none" style={[ink, styles.signed]}>
          Signed
        </Text>
        <View style={[styles.rule, { backgroundColor: tone.accent }]} />
        <Text variant="numeral" size="count" style={[ink, styles.wide]}>
          {date}
        </Text>
        {team && (
          <Text variant="eyebrow" style={[ink, styles.wide]}>
            {team}
          </Text>
        )}
      </View>
    </Animated.View>
  );
}

/**
 * "/signed": you're on the team (mock-up HfSigned). QR joins land here at once; join requests land
 * here when the pending screen sees the coach's approval. `?teamId=` names the team (else the
 * newest one).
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
  // The team you just joined lights the stage from here on.
  useLightTeam(team ? team.color : undefined);
  const teamLabel = team ? `${team.college.name.split(' ')[0]} ${team.name}` : params.teamName;
  const now = new Date();
  const date = `${shortDate(now.toISOString())} · ${now.getFullYear()}`.toUpperCase();
  const first = me?.firstName;
  // What's next, by role (the mock-up's Signed board).
  const welcome =
    role === 'athlete' ? (
      <>
        You’re on the roster{first ? `, ${first}` : ''}. Next up: build your{' '}
        <Text variant="lead" weight="semibold">
          Impact Card
        </Text>
        .
      </>
    ) : role === 'parent' ? (
      'You’re on the team with your child. Say hi to the roster and see what’s coming up.'
    ) : role === 'teen' ? (
      `You’re on the team${first ? `, ${first}` : ''}. Post to your team and say hi.`
    ) : (
      'You’re on the roster. The team feed, roster and events are open to you now.'
    );

  const next = () => {
    if (!role) return router.replace('/sign-up');
    router.replace(firstTab(role));
  };

  return (
    <Screen
      flush
      title="Signed"
      ground="navy"
      footer={
        <FadeSlideIn delay={duration.stamp}>
          <View style={styles.actions}>
            {role === 'athlete' && (
              <Button
                label="Make your Impact Card"
                icon="card"
                onPress={() => router.replace('/card')}
              />
            )}
            {role === 'parent' && (
              <Button
                label="Set up your child’s profile"
                onPress={() => router.replace('/child')}
              />
            )}
            <Button
              label="Enter the app"
              variant={role === 'athlete' || role === 'parent' ? 'ghost' : 'secondary'}
              onPress={next}
            />
          </View>
        </FadeSlideIn>
      }
    >
      <View style={[styles.head, { paddingTop: insets.top + spacing.md + spacing.xs }]}>
        <BrandRow />
        <StepBars step={3} total={3} ground="navy" />
      </View>
      <View style={styles.stampRow}>
        <Stamp date={date} team={teamLabel?.toUpperCase()} />
      </View>
      <FadeSlideIn delay={duration.stamp}>
        <View style={styles.welcome}>
          {team && (
            <RingAvatar
              decorative
              name={team.name}
              initials={monogram(`${team.college.name.split(' ')[0]} ${team.name}`)}
              uri={team.logoUrl}
              size={CREST}
              solid
            />
          )}
          <FlowTitle
            text={teamLabel ? `Welcome to ${teamLabel}` : 'Welcome to the team'}
            accent={teamLabel ?? 'the team'}
            ground="navy"
            center
          />
          <Col style={styles.center}>
            <Text variant="lead" style={styles.centerText}>
              {welcome}
            </Text>
          </Col>
          {roster.state.status === 'error' && (
            <Col>
              <StatusNote icon="warn" tone="attention">
                Couldn’t load the team: {describeError(roster.state.error)}
              </StatusNote>
            </Col>
          )}
        </View>
      </FadeSlideIn>
    </Screen>
  );
}

const useStyles = makeStyles((t) => ({
  head: { paddingHorizontal: spacing.md, gap: spacing.snug + spacing['2xs'] },
  stampRow: { alignItems: 'center', paddingTop: spacing.xl + spacing.sm },
  stamp: {
    padding: spacing.sm,
    borderRadius: radius.box,
    borderWidth: 3,
    backgroundColor: t.stage.panel,
    boxShadow: [
      { offsetX: 0, offsetY: 1, blurRadius: 0, color: t.stage.panelHighlight, inset: true },
      { offsetX: 0, offsetY: spacing.lg, blurRadius: spacing['2xl'], color: t.shadow.card },
    ],
  },
  stampInner: {
    alignItems: 'center',
    gap: spacing.tight,
    paddingVertical: spacing.snug,
    paddingHorizontal: spacing['2xl'],
    borderWidth: 2,
    borderRadius: radius.control,
  },
  official: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm + spacing['2xs'] },
  wide: { letterSpacing: spacing['2xs'] + 1 },
  signed: { letterSpacing: spacing.xs },
  rule: { alignSelf: 'stretch', height: 3 },
  welcome: { alignItems: 'center', gap: spacing.sm, paddingTop: spacing.xl + spacing.xs },
  center: { alignSelf: 'stretch' },
  centerText: { textAlign: 'center' },
  actions: { gap: spacing.sm + spacing['2xs'] },
}));
