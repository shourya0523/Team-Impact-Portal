import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { type CoachInvitePreview, LEGAL_DOCUMENT_NAMES } from '@team-impact/contracts';
import { layout, spacing } from '@team-impact/ui-tokens';
import { NAME_MAX } from '@/components/limits';
import { api } from '@/api';
import { shortDate } from '@/components/format';
import { CheckRow, errorMessage } from '@/components/signup';
import { Field, Panel } from '@/components/start/controls';
import { Col, FlowTitle, Half } from '@/components/start/kit';
import { Async, ErrorText, Screen } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { useRole } from '@/navigation/role';
import { monogram } from '@/theme';
import { Button, makeStyles, RingAvatar, Text, useLightTeam } from '@/ui';
import { TopBar } from '@/components/stage';

const CREST = layout.avatar.lg - spacing.sm;

/**
 * "/invite/[token]": a coach opens the link Team IMPACT (or a fellow coach) emailed them (mock-up
 * HfCoachInvite). A new coach creates their account here, with the invite's email; someone who
 * already has a coach account signs in first. Either way they land on the team.
 */
export default function CoachInvite() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const { state } = useApi(() => api.coachInvite(token), [token]);
  if (state.status === 'ready') return <Accept token={token} invite={state.data} />;
  // Loading, or a dead link: the same chrome, with the spinner or the reason.
  return (
    <Screen flush title="Join your team" bar={<TopBar back="Back" logo />}>
      <View style={styleSheet.page}>
        <FlowTitle eyebrow="Coach invite" text="Join your team" accent="team" />
        <Async state={state}>{() => null}</Async>
      </View>
    </Screen>
  );
}

function Accept({ token, invite }: { token: string; invite: CoachInvitePreview }) {
  const styles = useStyles();
  const { me, setMe, setRole, devSignIn } = useRole();
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [password, setPassword] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useLightTeam(invite.team.color);

  const signedInAsInvitee = me?.email === invite.email;
  const newAccount = !me && !invite.hasAccount;
  const teamName = `${invite.team.college.name.split(' ')[0]} ${invite.team.name}`;

  const accept = () => {
    setBusy(true);
    setError(null);
    api
      .acceptCoachInvite(
        token,
        newAccount
          ? { newAccount: { firstName, lastName, password, acceptTerms: acceptTerms as true } }
          : {},
      )
      .then(
        (coach) => {
          setMe(coach);
          setRole(coach.role);
          router.replace('/team');
        },
        (e: unknown) => {
          setError(errorMessage(e));
          setBusy(false);
        },
      );
  };

  return (
    <Screen
      flush
      title="Join your team"
      bar={<TopBar back="Back" logo />}
      footer={
        newAccount || signedInAsInvitee ? (
          <Button
            label={busy ? 'Joining…' : 'Accept and join the team'}
            disabled={
              busy ||
              (newAccount &&
                (!firstName.trim() || !lastName.trim() || password.length < 12 || !acceptTerms))
            }
            onPress={accept}
          />
        ) : !me && invite.hasAccount ? (
          <Button
            label="Sign in to accept"
            variant="secondary"
            onPress={() =>
              router.push(
                devSignIn
                  ? '/dev-sign-in'
                  : { pathname: '/sign-in', params: { next: `/invite/${token}` } },
              )
            }
          />
        ) : undefined
      }
    >
      <View style={styles.page}>
        <FlowTitle eyebrow="Coach invite" text="Join your team" accent="team" />
        <Panel lit>
          <View style={styles.team}>
            <RingAvatar
              decorative
              name={teamName}
              initials={monogram(teamName)}
              uri={invite.team.logoUrl}
              size={CREST}
              lead
            />
            <View style={styles.grow}>
              <Text variant="title">{teamName}</Text>
              <Text variant="small" weight="medium" color="muted">
                Invited by {invite.invitedBy.firstName} {invite.invitedBy.lastName}
              </Text>
              <Text variant="small" weight="medium" color="muted">
                For {invite.email} · expires {shortDate(invite.expiresAt)}
              </Text>
            </View>
          </View>
        </Panel>

        {me && !signedInAsInvitee && (
          <Col>
            <ErrorText>
              This invite is for {invite.email}. Sign out, then open the link again.
            </ErrorText>
          </Col>
        )}

        {!me && invite.hasAccount && (
          <Col>
            <Text color="secondary">
              {invite.email} already has an account. Sign in, then open this link again to join the
              team.
            </Text>
          </Col>
        )}

        {newAccount && (
          <>
            <Col>
              <Text weight="medium" color="muted">
                Create your coach account. Your email comes from the invite.
              </Text>
            </Col>
            <Col gap="md">
              <Field label="Email" value={invite.email} editable={false} right="lock" />
              <Half>
                <Field
                  label="First name"
                  value={firstName}
                  onChangeText={setFirstName}
                  autoComplete="given-name"
                  maxLength={NAME_MAX}
                  style={styles.grow}
                />
                <Field
                  label="Last name"
                  value={lastName}
                  onChangeText={setLastName}
                  autoComplete="family-name"
                  maxLength={NAME_MAX}
                  style={styles.grow}
                />
              </Half>
              <Field
                label="Password (12 characters or more)"
                value={password}
                onChangeText={setPassword}
                autoComplete="new-password"
                secureTextEntry
              />
            </Col>
            <Col>
              <CheckRow
                label={`I agree to the ${LEGAL_DOCUMENT_NAMES}`}
                checked={acceptTerms}
                onToggle={() => setAcceptTerms((v) => !v)}
              />
            </Col>
          </>
        )}

        {error && (
          <Col>
            <ErrorText>{error}</ErrorText>
          </Col>
        )}
      </View>
    </Screen>
  );
}

const styleSheet = StyleSheet.create({
  page: { gap: spacing.md, paddingTop: spacing.snug + spacing['2xs'] },
});

const useStyles = makeStyles(() => ({
  page: styleSheet.page,
  team: { flexDirection: 'row', alignItems: 'center', gap: spacing.snug + spacing['2xs'] },
  grow: { flex: 1 },
}));
