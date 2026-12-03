import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import {
  type CalendarEvent,
  type Community,
  MEMBERS_PRIVATE_MEDICAL,
} from '@team-impact/contracts';
import { layout, spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { monthDay, ROLE_LABEL, shortDate } from '@/components/format';
import { PersonLine } from '@/components/team/kit';
import { Async } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { useRole } from '@/navigation/role';
import { Icon, makeStyles, Pill, Text, useStage, useTheme, type IconName } from '@/ui';

/** The date column on an event row (mock-up `datetile`, 56 wide). */
const DATE = layout.app.tile - spacing.xs;

/**
 * A quiet line for "nothing here" and "not for you" states (mock-up empty tab): a muted icon over a
 * centred line, no box.
 */
export function EmptyNote({ icon = 'people', children }: { icon?: IconName; children: string }) {
  const styles = useStyles();
  const theme = useTheme();
  return (
    <View style={styles.note}>
      <Icon name={icon} size={36} strokeWidth={1.6} color={theme.text.muted} />
      <Text variant="body" color="muted" style={styles.center}>
        {children}
      </Text>
    </View>
  );
}

/** One event (mock-up `evrow`): the date in the jersey face, the title and where and who. */
function EventRow({ event, top }: { event: CalendarEvent; top: boolean }) {
  const styles = useStyles();
  const stage = useStage();
  const d = monthDay(event.startsAt);
  const held = event.moderation !== 'approved';
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/events/[id]', params: { id: event.id } })}
      accessibilityRole="button"
      accessibilityLabel={`${event.title}, ${d.weekday} ${d.month} ${d.day}`}
      style={({ pressed }) => [styles.row, top && styles.hairline, pressed && styles.pressed]}
    >
      <View style={styles.date} accessibilityElementsHidden importantForAccessibility="no">
        <Text variant="eyebrow" style={{ color: stage.accent }}>
          {d.month}
        </Text>
        <Text variant="numeral" size="md">
          {d.day}
        </Text>
      </View>
      <View style={styles.text}>
        <Text variant="title">{event.title}</Text>
        <Text variant="small" color="muted" numberOfLines={1}>
          {d.weekday} · {d.time} · {event.location}
        </Text>
        <Text variant="small" color="muted">
          By {event.host.firstName} {event.host.lastName} · {event.goingCount} going
        </Text>
      </View>
      {held ? (
        <Pill label="In review" tone="warn" caps={false} />
      ) : (
        event.myRsvp === 'going' && <Pill label="Going" tone="good" caps={false} />
      )}
    </Pressable>
  );
}

/** The Events tab: what's coming up in this community. */
export function CommunityEvents({ community }: { community: Community }) {
  const { state } = useApi(() => api.communityEvents(community.id), [community.id]);
  return (
    <Async state={state}>
      {(events) =>
        events.length ? (
          <View>
            {events.map((e, i) => (
              <EventRow key={e.id} event={e} top={i > 0} />
            ))}
          </View>
        ) : (
          <EmptyNote icon="calendar">
            {community.myMembership
              ? 'No events coming up. Anyone here can plan one from Events.'
              : 'Join to see events here.'}
          </EmptyNote>
        )
      }
    </Async>
  );
}

function MemberList({ community }: { community: Community }) {
  const { me } = useRole();
  const { state } = useApi(() => api.communityMembers(community.id), [community.id]);
  return (
    <Async state={state}>
      {(members) =>
        members.length ? (
          <View>
            {members.map(({ user, joinedAt }, i) => (
              <PersonLine
                key={user.id}
                name={`${user.firstName} ${user.lastName}`}
                uri={user.avatarUrl}
                lead={user.role === 'coach' || user.role === 'staff'}
                detail={`${ROLE_LABEL[user.role]} · joined ${shortDate(joinedAt)}`}
                right={user.id === me?.id ? <Pill label="You" caps={false} /> : undefined}
                top={i > 0}
              />
            ))}
          </View>
        ) : (
          <EmptyNote>No one to show yet.</EmptyNote>
        )
      }
    </Async>
  );
}

/**
 * The Members tab. Lists only reach members. Nobody is told who else is in a medical community,
 * Team Impact's community is everyone (count only), and recruiters see members of nothing.
 */
export function CommunityMembers({ community }: { community: Community }) {
  const { role } = useRole();
  if (community.kind === 'medical')
    return <EmptyNote icon="lock">{`${MEMBERS_PRIVATE_MEDICAL}.`}</EmptyNote>;
  if (community.kind === 'team_impact') {
    return (
      <EmptyNote>{`Everyone at Team Impact is here: ${community.memberCount} members.`}</EmptyNote>
    );
  }
  if (role === 'recruiter')
    return <EmptyNote icon="lock">Member lists aren’t shown to recruiters.</EmptyNote>;
  if (!community.myMembership) {
    const isPrivate = community.kind === 'interest' && community.private;
    return (
      <EmptyNote icon={isPrivate ? 'lock' : 'people'}>
        {isPrivate
          ? 'Private community: only members see who’s here.'
          : `Join to see who’s here. ${community.memberCount} members so far.`}
      </EmptyNote>
    );
  }
  return <MemberList community={community} />;
}

const useStyles = makeStyles((t) => ({
  pressed: { opacity: 0.85 },
  hairline: { borderTopWidth: 1, borderTopColor: t.hairline },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.snug,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md - spacing['2xs'],
  },
  date: { width: DATE, alignItems: 'center', gap: spacing.xs },
  text: { flex: 1, gap: spacing['2xs'] },
  note: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xl,
  },
  center: { textAlign: 'center' },
}));
