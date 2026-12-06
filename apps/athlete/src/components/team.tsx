import { router } from 'expo-router';
import { View } from 'react-native';
import type { Role, TeamMember, UserSummary } from '@team-impact/contracts';
import { radius, spacing } from '@team-impact/ui-tokens';
import { useRole } from '@/navigation/role';
import { Button, Text, makeStyles } from '@/ui';
import { ROLE_LABEL, shortDate } from './format';

/**
 * Team tab composites, shared by the roster and the coach's screens. A coach on several teams
 * manages the first one for now; a team picker comes with multi-team coaches.
 */
export const useTeamId = (): string | null => useRole().me?.teamIds[0] ?? null;

export const fullName = (u: Pick<UserSummary, 'firstName' | 'lastName'>) =>
  `${u.firstName} ${u.lastName}`;

const JOINED_VIA: Record<TeamMember['joinedVia'], string> = {
  coach_invite: 'invited',
  join_request: 'approved',
  qr_code: 'joined with a code',
};

/** "Coach · invited by Dana Lee Oct 3", "Athlete · joined with a code Oct 5". */
export const joinedLine = (m: TeamMember) =>
  `${ROLE_LABEL[m.user.role]} · ${JOINED_VIA[m.joinedVia]}${
    m.addedBy ? ` by ${fullName(m.addedBy)}` : ''
  } ${shortDate(m.joinedAt)}`;

/** "JUMBQ7K4" reads out as "JUMB-Q7K4". */
export const formatShortCode = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;

/** "Mateo", "Mateo and Ella", "Mateo, Ella and Ben". */
export const nameList = (names: string[]) =>
  names.length <= 1
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** Opens someone's profile, from a roster row or anywhere else a person is listed. */
export const openProfile = (userId: string) =>
  router.push({ pathname: '/me/profile/[id]', params: { id: userId } });

/**
 * Who may ask to join a team (join requests and QR codes): athletes, parents and teens. Coaches
 * are invited; members, recruiters and staff never join one. Joining is optional (open community
 * §2): nobody needs a team to use the app.
 */
export const canAskToJoinTeam = (role: Role | null) =>
  role === 'athlete' || role === 'parent' || role === 'teen';

/**
 * Whether a roster row is an alum: an athlete whose class year is over (`isAlumni`). The roster
 * contract doesn't carry it yet, so this reads an `alumni` flag when the API sends one and
 * otherwise says no; alumni stay listed either way.
 */
export const isAlumMember = (m: TeamMember) =>
  m.user.role === 'athlete' && (m as TeamMember & { alumni?: boolean }).alumni === true;

/** The Team tab without a team: joining is optional, so it's an invitation, not an empty state. */
export function JoinTeam() {
  const styles = useStyles();
  const isParent = useRole().role === 'parent';
  return (
    <View style={styles.empty}>
      <Text variant="display" size="xs" color="ink">
        Join a team
      </Text>
      <Text variant="small" color="secondary" style={styles.center}>
        {isParent
          ? 'Find your child’s team and ask to join, or scan the coach’s QR code. A coach says yes before you see anything of the team.'
          : 'Find your team and ask to join, or scan the coach’s QR code. A coach says yes before you see anything of the team.'}
      </Text>
      <Button
        label="Find a team"
        icon="search"
        onPress={() => router.push('/onboarding/find-team')}
      />
      <Button
        label="Scan a QR code"
        icon="qr"
        variant="secondary"
        onPress={() => router.push('/scan')}
      />
    </View>
  );
}

/** Shown when the signed-in account isn't on a team yet. */
export function NoTeam() {
  const styles = useStyles();
  return (
    <View style={styles.empty}>
      <Text variant="display" size="xs" color="ink">
        No team yet
      </Text>
      <Text variant="small" color="secondary" style={styles.center}>
        Once your coach lets you in, your team shows up here.
      </Text>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  center: { textAlign: 'center' },
  empty: {
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: t.hairline,
    borderRadius: radius.box,
    padding: spacing.lg,
    alignItems: 'center',
    gap: spacing.sm,
  },
}));
