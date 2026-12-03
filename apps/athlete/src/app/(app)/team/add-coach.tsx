import { useState } from 'react';
import { View } from 'react-native';
import { Email } from '@team-impact/contracts';
import { spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { dateTime, shortDate } from '@/components/format';
import { TitleBlock } from '@/components/stage';
import { fullName, NoTeam, useTeamId } from '@/components/team';
import { Note, PageBar } from '@/components/team/kit';
import { Async, ErrorText, Gutter, Screen, SectionLabel } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { Button, GlassPanel, Icon, Input, makeStyles, Text, useStage, useTheme } from '@/ui';

/**
 * "/team/add-coach": a coach invites another coach by email. The invite is single-use, lasts 7
 * days and only works for that email; it's accepted from the emailed link.
 */
export default function AddCoach() {
  const styles = useStyles();
  const theme = useTheme();
  const stage = useStage();
  const teamId = useTeamId();
  const invites = useApi(
    () => (teamId ? api.coachInvites(teamId) : Promise.resolve(null)),
    [teamId],
  );
  const [email, setEmail] = useState('');
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const send = () => {
    if (!teamId) return;
    const parsed = Email.safeParse(email.trim());
    if (!parsed.success) {
      setFieldError('Enter an email address');
      return;
    }
    setFieldError(undefined);
    setBusy(true);
    api.inviteCoach(teamId, parsed.data).then(
      (invite) => {
        setBusy(false);
        setError(null);
        setEmail('');
        setSent(invite.email);
        invites.reload();
      },
      (e: Error) => {
        setBusy(false);
        setError(e.message);
      },
    );
  };

  const revoke = (id: string) =>
    api.revokeCoachInvite(id).then(invites.reload, (e: Error) => setError(e.message));

  const hl = { color: stage.accent };

  return (
    <Screen title="Add a coach" bar={<PageBar label="Team" />}>
      <TitleBlock eyebrow="Team" title="Add a coach" accent="coach" />
      {!teamId ? (
        <Gutter>
          <NoTeam />
        </Gutter>
      ) : (
        <>
          <Gutter>
            {/* What the invite does is the screen's subject, so it reads in full (mock-up panel). */}
            <GlassPanel style={styles.explain}>
              <Text variant="body">
                We’ll email them a link to join as a coach. It works{' '}
                <Text variant="body" weight="semibold" style={hl}>
                  once
                </Text>
                , for that email, for{' '}
                <Text variant="body" weight="semibold" style={hl}>
                  7 days
                </Text>
                . Coaches approve requests, remove members and make QR codes.
              </Text>
            </GlassPanel>
          </Gutter>
          <Gutter>
            <Input
              label="Their email"
              placeholder="coach@college.edu"
              value={email}
              onChangeText={(v) => {
                setEmail(v);
                setSent(null);
              }}
              error={fieldError}
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
              onSubmitEditing={send}
            />
            <Button
              label={busy ? 'Sending…' : 'Send invite'}
              icon="mail"
              disabled={busy}
              onPress={send}
            />
            {error && <ErrorText>{error}</ErrorText>}
            {sent && (
              <Note icon="check" tone="good">
                Invite sent to {sent}
              </Note>
            )}
          </Gutter>
          <View>
            <SectionLabel>Waiting to accept</SectionLabel>
            <Async state={invites.state} onRetry={invites.reload}>
              {(list) =>
                list && list.length ? (
                  list.map((i, n) => (
                    <View key={i.id} style={[styles.row, n > 0 && styles.hairline]}>
                      <Icon name="mail" size={26} color={theme.text.muted} />
                      <View style={styles.grow}>
                        <Text variant="lead" weight="semibold" numberOfLines={1}>
                          {i.email}
                        </Text>
                        <Text variant="small" color="muted">
                          Sent {shortDate(i.createdAt)} by {fullName(i.invitedBy)} · expires{' '}
                          {dateTime(i.expiresAt)}
                        </Text>
                      </View>
                      <Button
                        label="Cancel"
                        variant="ghost"
                        size="sm"
                        accessibilityLabel={`Cancel the invite to ${i.email}`}
                        onPress={() => revoke(i.id)}
                      />
                    </View>
                  ))
                ) : (
                  <Text variant="small" color="muted" style={styles.empty}>
                    No invites waiting.
                  </Text>
                )
              }
            </Async>
          </View>
        </>
      )}
    </Screen>
  );
}

const useStyles = makeStyles((t) => ({
  explain: { padding: spacing.md },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.snug,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.snug,
  },
  hairline: { borderTopWidth: 1, borderTopColor: t.hairline },
  grow: { flex: 1, gap: spacing['2xs'] },
  empty: { paddingHorizontal: spacing.md, paddingTop: spacing.sm },
}));
