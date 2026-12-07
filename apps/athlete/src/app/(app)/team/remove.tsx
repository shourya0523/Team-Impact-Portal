import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import type { TeamRoster } from '@team-impact/contracts';
import { spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { describeError } from '@/api/errors';
import { StatusNote } from '@/components/stage';
import { fullName, joinedLine, nameList, NoTeam, useTeamId } from '@/components/team';
import { PersonLine } from '@/components/team/kit';
import { Async, ErrorText, Gutter, Screen, useHideTabBar } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { Button, GlassPanel, makeStyles, Sheet, Text } from '@/ui';

/** The member's avatar on the confirm panel (mock-up `crest`, 56). */
const BIG = 56;

const findMember = (r: TeamRoster, userId: string) => {
  const parent = r.parents.find((p) => p.user.id === userId);
  if (parent) return { member: parent, children: parent.children };
  const member = [...r.coaches, ...r.athletes, ...r.teens].find((m) => m.user.id === userId);
  return member ? { member, children: [] } : null;
};

/**
 * "/team/remove?userId=": confirm taking someone off the team. A parent's under-13 children leave
 * with them, since a child's profile is only for its team and family; the sheet says so first.
 */
export default function RemoveMember() {
  const styles = useStyles();
  const { userId } = useLocalSearchParams<{ userId: string }>();
  const teamId = useTeamId();
  const roster = useApi(() => (teamId ? api.roster(teamId) : Promise.resolve(null)), [teamId]);
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A confirm step: the mock-up drops the tab bar so the sheet's two answers are the only way on.
  useHideTabBar();

  return (
    <Screen back="Team" eyebrow="Team" title="Remove a member" accent="member">
      <Gutter>
        <Async state={roster.state} onRetry={roster.reload}>
          {(r) => {
            const found = r && userId ? findMember(r, userId) : null;
            if (!r || !teamId) return <NoTeam />;
            if (!found) return <ErrorText>That person isn’t on the team anymore.</ErrorText>;
            const { member, children } = found;
            const name = fullName(member.user);
            const kids = nameList(children.map((c) => c.firstName));
            const remove = () => {
              setBusy(true);
              api.removeMember(teamId, member.user.id).then(
                () => router.back(),
                (e: unknown) => {
                  setBusy(false);
                  setError(describeError(e));
                },
              );
            };
            return (
              <>
                <GlassPanel>
                  <PersonLine
                    name={name}
                    uri={member.user.avatarUrl}
                    size={BIG}
                    detail={
                      children.length
                        ? `Parent of ${kids} · ${joinedLine(member).split(' · ').slice(1).join(' · ')}`
                        : joinedLine(member)
                    }
                    top={false}
                  />
                </GlassPanel>
                <Button
                  label={`Remove ${member.user.firstName}`}
                  variant="danger"
                  onPress={() => setOpen(true)}
                />
                <Sheet visible={open} title={`Remove ${name}?`} onClose={() => setOpen(false)}>
                  <Text variant="body">
                    {name} loses access to the team, its posts and events. They can ask to join
                    again or use a new QR code.
                  </Text>
                  {children.length > 0 && (
                    <StatusNote icon="child" tone="warn">
                      {/* Ink, not the warn yellow: that is AA as a dot, not as text. */}
                      <Text variant="label" weight="semibold">
                        {kids} {children.length === 1 ? 'leaves' : 'leave'} too.
                      </Text>{' '}
                      Children’s profiles are run by their parent and seen only by their team and
                      family, so they come off the team with {member.user.firstName}.
                    </StatusNote>
                  )}
                  {error && <ErrorText>{error}</ErrorText>}
                  <View style={styles.buttons}>
                    <Button
                      label="Keep them"
                      variant="secondary"
                      stretch
                      onPress={() => router.back()}
                    />
                    <Button
                      label={busy ? 'Removing…' : 'Remove'}
                      variant="danger"
                      stretch
                      disabled={busy}
                      accessibilityLabel={`Remove ${name} from the team`}
                      onPress={remove}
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
