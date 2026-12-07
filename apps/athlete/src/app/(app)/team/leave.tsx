import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { describeError } from '@/api/errors';
import { StatusNote } from '@/components/stage';
import { nameList, NoTeam, useTeamId } from '@/components/team';
import { Async, ErrorText, Gutter, Screen, useHideTabBar } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { useRole } from '@/navigation/role';
import { Button, GlassPanel, makeStyles, Sheet, Text } from '@/ui';

/**
 * "/team/leave": a parent takes their family off the team. Their children leave with them, since
 * a child's profile is only for its team and family; the sheet says so first. Afterwards they
 * land on the join search, as a new parent would.
 */
export default function LeaveTeam() {
  const styles = useStyles();
  const { me, setMe } = useRole();
  const teamId = useTeamId();
  const roster = useApi(() => (teamId ? api.roster(teamId) : Promise.resolve(null)), [teamId]);
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A confirm step, like removing a member: the sheet's two answers are the only way on.
  useHideTabBar();

  const leave = (id: string) => {
    setBusy(true);
    setError(null);
    api
      .leaveTeam(id)
      .then(() => api.me())
      .then(
        (updated) => {
          setMe(updated);
          // Back to the Team tab, which offers "Join a team" now there is none: joining is optional.
          router.replace('/team');
        },
        (e: unknown) => {
          setBusy(false);
          setError(describeError(e));
        },
      );
  };

  return (
    <Screen back="Team" eyebrow="Team" title="Leave the team">
      <Gutter>
        <Async state={roster.state} onRetry={roster.reload}>
          {(r) => {
            if (!r || !teamId) return <NoTeam />;
            const children = r.parents.find((p) => p.user.id === me?.id)?.children ?? [];
            const kids = nameList(children.map((c) => c.firstName));
            return (
              <>
                <GlassPanel>
                  <Text variant="title">
                    {r.team.college.name} {r.team.name}
                  </Text>
                </GlassPanel>
                <Button label="Leave team" variant="danger" onPress={() => setOpen(true)} />
                <Sheet
                  visible={open}
                  title={`Leave ${r.team.name}?`}
                  onClose={() => setOpen(false)}
                >
                  <Text variant="body">
                    You lose access to {r.team.name}, its posts and events. You can ask to join
                    again later.
                  </Text>
                  {children.length > 0 && (
                    <StatusNote icon="child" tone="warn">
                      {/* Ink, not the warn yellow: that is AA as a dot, not as text. */}
                      <Text variant="label" weight="semibold">
                        {kids} {children.length === 1 ? 'leaves' : 'leave'} too.
                      </Text>{' '}
                      Children’s profiles are seen only by their team and family, so they come off
                      the team with you.
                    </StatusNote>
                  )}
                  {error && <ErrorText>{error}</ErrorText>}
                  <View style={styles.buttons}>
                    <Button
                      label="Stay"
                      variant="secondary"
                      stretch
                      onPress={() => router.back()}
                    />
                    <Button
                      label={busy ? 'Leaving…' : 'Leave'}
                      variant="danger"
                      stretch
                      disabled={busy}
                      accessibilityLabel={`Leave ${r.team.name}`}
                      onPress={() => leave(teamId)}
                    />
                  </View>
                </Sheet>
              </>
            );
          }}
        </Async>
      </Gutter>
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  buttons: { flexDirection: 'row', gap: spacing.sm, paddingTop: spacing.xs },
}));
