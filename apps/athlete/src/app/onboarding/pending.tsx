import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { spacing } from '@team-impact/ui-tokens';
import { errorMessage } from '@/components/signup';
import { Panel } from '@/components/start/controls';
import { Badge, BrandRow, Col, FlowTitle, StepBars, useTone } from '@/components/start/kit';
import { api, ApiRequestError } from '@/api';
import { teamIdOf, teamLabel } from '@/components/teamLink';
import { useApi } from '@/hooks/useApi';
import { useRole } from '@/navigation/role';
import { Button, Icon, Text, makeStyles, useTheme } from '@/ui';
import { Screen } from '@/components/ui';
import { StatusNote } from '@/components/stage';

const DOT = 28;
const RAIL = 22;
/** How often the screen asks whether the coach has approved, while it's open. */
const POLL_MS = 15_000;
const CHECK = 72;

/** One step of the request (mock-up `stepper`): done (green), now (white ring), next (dashed). */
function Step({
  title,
  note,
  state,
  last,
}: {
  title: string;
  note: string;
  state: 'done' | 'now' | 'next';
  last?: boolean;
}) {
  const styles = useStyles();
  const theme = useTheme();
  const tone = useTone('navy');
  return (
    <View style={styles.step}>
      <View style={styles.rail}>
        <View
          style={[
            styles.dot,
            state === 'done' && styles.dotDone,
            state === 'now' && styles.dotNow,
            state === 'next' && styles.dotNext,
          ]}
        >
          {state === 'done' && <Icon name="check" size={16} color={theme.ground} strokeWidth={3} />}
        </View>
        {!last && <View style={styles.line} />}
      </View>
      <View style={styles.stepText}>
        <Text
          variant="lead"
          weight="semibold"
          style={state === 'next' ? { color: tone.muted } : null}
        >
          {title}
        </Text>
        <Text variant="small" weight="medium" style={{ color: tone.muted }}>
          {note}
        </Text>
      </View>
    </View>
  );
}

/**
 * "/onboarding/pending": waiting on the coach. While open it re-reads `/me` every so often (and on
 * "Check again"); once the team is in `teamIds`, the coach approved and the Signed screen takes over.
 */
export default function Pending() {
  const styles = useStyles();
  const teamId = teamIdOf(useLocalSearchParams()) ?? undefined;
  // The team's name comes from the API, not the link.
  const found = useApi(() => (teamId ? api.joinTeam(teamId) : Promise.resolve(null)), [teamId]);
  const teamTitle =
    found.state.status === 'ready' && found.state.data ? teamLabel(found.state.data) : '';
  const { me, setMe, signOut: endSession } = useRole();
  const insets = useSafeAreaInsets();
  const [checking, setChecking] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Without a team id (an older link), any team that wasn't there when we arrived counts.
  const known = useRef(me?.teamIds ?? []);

  const check = useCallback(
    (byHand: boolean) => {
      if (byHand) {
        setChecking(true);
        setNote(null);
        setError(null);
      }
      return api.me().then(
        (updated) => {
          const approved = teamId
            ? updated.teamIds.includes(teamId)
            : updated.teamIds.some((t) => !known.current.includes(t));
          setChecking(false);
          if (approved) {
            setMe(updated);
            router.replace({
              pathname: '/signed',
              params: { teamId: teamId ?? updated.teamIds.at(-1) ?? '' },
            });
          } else if (byHand) {
            setNote('Not yet. The coach hasn’t answered, so hang tight.');
          }
        },
        (e: unknown) => {
          setChecking(false);
          if (byHand) setError(errorMessage(e));
        },
      );
    },
    [teamId, setMe],
  );

  // Asking another team takes this request back first, so the coach can't let you in later and
  // leave you on two teams. If they already said yes, go where an approval goes instead.
  const [switching, setSwitching] = useState(false);
  const pickDifferentTeam = () => {
    if (!teamId) return router.replace('/onboarding/find-team');
    setSwitching(true);
    setError(null);
    api.withdrawJoinRequest(teamId).then(
      () => router.replace('/onboarding/find-team'),
      (e: unknown) => {
        setSwitching(false);
        if (e instanceof ApiRequestError && e.status === 409) return void check(true);
        // Nothing left to withdraw (the coach declined it, say): carry on to the search.
        if (e instanceof ApiRequestError && e.status === 404) {
          return router.replace('/onboarding/find-team');
        }
        setError(errorMessage(e));
      },
    );
  };

  const signOut = () => {
    // Ends the session (mock or real), even if the API can't be reached.
    void endSession();
    router.replace('/welcome');
  };

  useEffect(() => {
    const timer = setInterval(() => void check(false), POLL_MS);
    void check(false);
    return () => clearInterval(timer);
  }, [check]);

  return (
    <Screen
      flush
      title="Request sent"
      ground="navy"
      footer={
        <>
          <Button
            label={checking ? 'Checking…' : 'Check again'}
            disabled={checking}
            onPress={() => void check(true)}
          />
          <Button
            label="Have the coach’s QR? Scan it"
            variant="secondary"
            icon="qr"
            onPress={() => router.push('/scan')}
          />
          <Button
            label={switching ? 'Withdrawing request…' : 'Pick a different team'}
            variant="ghost"
            disabled={switching}
            onPress={pickDifferentTeam}
          />
          <Button label="Sign out" variant="ghost" onPress={signOut} />
        </>
      }
    >
      <View style={[styles.head, { paddingTop: insets.top + spacing.md + spacing.xs }]}>
        <BrandRow />
        <StepBars step={3} total={3} ground="navy" />
      </View>
      <View style={styles.badge}>
        <Badge icon="check" size={CHECK} />
      </View>
      <View style={styles.copy}>
        <FlowTitle text="Request sent" accent="sent" ground="navy" />
        <Col>
          <Text variant="lead">
            The coach has your request to join {teamTitle || 'the team'}. We’ll tell you the moment
            it’s approved.
          </Text>
        </Col>
      </View>
      <Panel style={styles.steps}>
        <Step title="Request sent" note="Just now" state="done" />
        <Step title="Coach reviews it" note="Usually within a day or two" state="now" />
        <Step title="You’re on the team" note="Roster, feed and events open up" state="next" last />
      </Panel>
      {(note || error) && (
        <Col style={styles.status}>
          {note && (
            <StatusNote icon="clock" tone="ink">
              {note}
            </StatusNote>
          )}
          {error && (
            <StatusNote icon="warn" tone="attention">
              Couldn’t check: {error}
            </StatusNote>
          )}
        </Col>
      )}
    </Screen>
  );
}

const useStyles = makeStyles((t) => ({
  head: { paddingHorizontal: spacing.md, gap: spacing.snug + spacing['2xs'] },
  badge: { paddingHorizontal: spacing.md, paddingTop: spacing.xl - spacing.xs },
  copy: { gap: spacing.sm, paddingTop: spacing.lg - spacing['2xs'] },
  steps: { marginTop: spacing.lg + spacing.xs, paddingBottom: spacing['2xs'], gap: spacing.none },
  status: { marginTop: spacing.snug },
  step: { flexDirection: 'row', gap: spacing.snug + spacing['2xs'] },
  rail: { alignItems: 'center' },
  stepText: { flex: 1, paddingBottom: spacing.md },
  dot: {
    width: DOT,
    height: DOT,
    borderRadius: DOT / 2,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotDone: { backgroundColor: t.stage.good, borderColor: t.stage.good },
  dotNow: { borderColor: t.text.primary },
  dotNext: { borderStyle: 'dashed', borderColor: t.text.muted },
  line: { flex: 1, width: 2, minHeight: RAIL, backgroundColor: t.stage.ring },
}));
