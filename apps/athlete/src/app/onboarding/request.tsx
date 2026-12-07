import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import type { CreateJoinRequest, NewChild, ParentRelationship } from '@team-impact/contracts';
import { spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { ApiRequestError } from '@/api/client';
import { ROLE_LABEL } from '@/components/format';
import { errorMessage } from '@/components/signup';
import { ChildRows } from '@/components/start/ChildRows';
import { Panel, PanelLabel, TileGroup, TileRadio } from '@/components/start/controls';
import { Col, FlowSubtitle, StepBars } from '@/components/start/kit';
import { teamIdOf, teamLabel } from '@/components/teamLink';
import { useApi } from '@/hooks/useApi';
import { TeamBanner } from '@/components/start/TeamBanner';
import { Async, ErrorText, Info, Screen } from '@/components/ui';
import { useRole } from '@/navigation/role';
import { Button, makeStyles, RingAvatar, Text, useLightTeam } from '@/ui';
import { TopBar } from '@/components/stage';

const YEARS = [2027, 2028, 2029, 2030];

/**
 * "/onboarding/request": the slow lane. Athletes give their class year, parents say parent or
 * guardian, teens just ask. Nothing about the team shows until a coach approves.
 */
export default function Request() {
  const styles = useStyles();
  // The link names only which team; its name, colour and logo come from the API, never the link.
  const teamId = teamIdOf(useLocalSearchParams());
  const found = useApi(
    () => (teamId ? api.joinTeam(teamId) : Promise.reject(new Error('No team in this link'))),
    [teamId],
  );
  const team = found.state.status === 'ready' ? found.state.data : null;
  const { role, me } = useRole();
  const [classYear, setClassYear] = useState<number | null>(null);
  const [relationship, setRelationship] = useState<ParentRelationship | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** A 409: they already asked (or are already on the team), so the pending screen sorts it out. */
  const [alreadyAsked, setAlreadyAsked] = useState(false);
  const [sending, setSending] = useState(false);
  // The screen knows the team: its colour lights the stage and the banner's edge.
  useLightTeam(team?.color ?? null);

  const [children, setChildren] = useState<NewChild[]>([]);

  const body: CreateJoinRequest | null = !team
    ? null
    : role === 'athlete' && classYear
      ? { role, teamId: team.id, classYear }
      : role === 'parent' && relationship
        ? { role, teamId: team.id, relationship, ...(children.length ? { children } : {}) }
        : role === 'teen'
          ? { role, teamId: team.id }
          : null;

  const send = () => {
    if (!body || !team) return;
    setSending(true);
    setError(null);
    api.requestToJoin(body).then(
      () => router.replace({ pathname: '/onboarding/pending', params: { teamId: team.id } }),
      (e: unknown) => {
        setError(errorMessage(e));
        setAlreadyAsked(e instanceof ApiRequestError && e.status === 409);
        setSending(false);
      },
    );
  };

  const detail =
    role === 'athlete' && classYear
      ? `Athlete · Class of ${classYear}`
      : role === 'parent' && relationship
        ? `${relationship === 'parent' ? 'Parent' : 'Guardian'}`
        : role
          ? ROLE_LABEL[role]
          : '';

  const name = me ? `${me.firstName} ${me.lastName}` : '';
  const initials = me ? `${me.firstName[0] ?? ''}${me.lastName[0] ?? ''}`.toUpperCase() : '';
  const kids = children.map((c) => `${c.firstName} ${c.lastInitial.toUpperCase()}.`).join(', ');

  return (
    <Screen
      flush
      title="Ask to join"
      bar={<TopBar back="Back" fallback="/onboarding/find-team" logo />}
      footer={
        <Button
          label={sending ? 'Sending…' : 'Send request'}
          onPress={send}
          disabled={!body || sending}
        />
      }
    >
      {team ? (
        <TeamBanner
          eyebrow={role === 'parent' ? 'Asking to join with your child' : 'Asking to join'}
          name={teamLabel(team)}
          logoUrl={team.logoUrl}
          sub={team.division ? `Division ${team.division}` : undefined}
        />
      ) : (
        <Async
          state={found.state}
          onRetry={found.reload}
          loading={
            <Col>
              <ActivityIndicator accessibilityLabel="Loading the team" />
            </Col>
          }
          notFound={
            <Col>
              <ErrorText>We couldn’t find that team. Go back and search for it again.</ErrorText>
            </Col>
          }
        >
          {() => null}
        </Async>
      )}
      <View style={styles.page}>
        <View style={styles.bars}>
          <StepBars step={2} total={3} />
        </View>

        {role === 'athlete' && (
          <>
            <FlowSubtitle text="What’s your class?" accent="class?" />
            <TileGroup label="Class year">
              {YEARS.map((y) => (
                <TileRadio
                  key={y}
                  label={String(y)}
                  on={classYear === y}
                  onPress={() => setClassYear(y)}
                />
              ))}
            </TileGroup>
          </>
        )}
        {role === 'parent' && (
          <>
            <FlowSubtitle text="You are their…" accent="their…" />
            <TileGroup label="You are their">
              <TileRadio
                label="PARENT"
                small
                on={relationship === 'parent'}
                onPress={() => setRelationship('parent')}
              />
              <TileRadio
                label="GUARDIAN"
                small
                on={relationship === 'guardian'}
                onPress={() => setRelationship('guardian')}
              />
            </TileGroup>
            <ChildRows value={children} onChange={setChildren} />
          </>
        )}
        {role === 'teen' && <FlowSubtitle text="Ready to ask?" accent="ask?" />}

        {me && (
          <Panel style={styles.sees}>
            <PanelLabel>The coach will see</PanelLabel>
            <View style={styles.person}>
              <RingAvatar decorative name={name} initials={initials} size={48} />
              <View style={styles.grow}>
                <Text variant="lead" weight="semibold">
                  {name}
                </Text>
                <Text variant="small" weight="medium" color="muted">
                  {detail}
                </Text>
              </View>
            </View>
            {role === 'athlete' && (
              <Text variant="label" weight="medium" color="muted">
                That’s all the coach needs. No resume yet; you’ll build your Impact Card after
                you’re signed.
              </Text>
            )}
            {role === 'parent' && children.length > 0 && (
              <Text variant="label" weight="medium" color="muted">
                {`Your ${children.length === 1 ? 'child' : 'children'}: `}
                <Text variant="label" weight="semibold">
                  {kids}, with age only
                </Text>
                . Never a birth date.
              </Text>
            )}
          </Panel>
        )}

        {role === 'parent' && (
          <Col>
            <Info label="Who can see this" icon="lock">
              Your child’s profile is only ever seen by the team and family. Nothing about the team
              shows until the coach approves you.
            </Info>
          </Col>
        )}

        {(error || alreadyAsked) && (
          <Col>
            {error && <ErrorText>{error}</ErrorText>}
            {alreadyAsked && (
              <Button
                label="See your request"
                variant="secondary"
                onPress={() =>
                  router.replace({
                    pathname: '/onboarding/pending',
                    params: { teamId: teamId ?? '' },
                  })
                }
              />
            )}
          </Col>
        )}
      </View>
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  page: { gap: spacing.md },
  bars: { paddingHorizontal: spacing.md, paddingTop: spacing.sm, marginBottom: spacing.xs },
  sees: { marginTop: spacing.xs },
  person: { flexDirection: 'row', alignItems: 'center', gap: spacing.snug },
  grow: { flex: 1 },
}));
