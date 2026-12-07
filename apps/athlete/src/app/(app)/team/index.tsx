import { router, useFocusEffect } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import type {
  DecideJoinRequest,
  JoinRequest,
  SharedContact,
  TeamMember,
  TeamRoster,
} from '@team-impact/contracts';
import { spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { describeError } from '@/api/errors';
import { ContactLinks, hasContact } from '@/components/contact';
import { ROLE_LABEL, shortDate } from '@/components/format';
import {
  canAskToJoinTeam,
  fullName,
  isAlumMember,
  joinedLine,
  JoinTeam,
  nameList,
  NoTeam,
  openProfile,
  useTeamId,
} from '@/components/team';
import { StatusNote } from '@/components/stage';
import { PersonLine, ToolTile } from '@/components/team/kit';
import { Async, ErrorText, Gutter, Screen, SectionLabel, Segmented } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { useRole } from '@/navigation/role';
import { Button, Icon, LitBorder, makeStyles, Pill, Text, useLightTeam, useTheme } from '@/ui';

type Tab = 'athletes' | 'families' | 'coaches' | 'teens';
type Decision = DecideJoinRequest['decision'];

const TAB_LABEL: Record<Tab, string> = {
  athletes: 'Athletes',
  families: 'Families',
  coaches: 'Coaches',
  teens: 'Teens',
};

/** "Athlete · Class of 2027 · asked Oct 3", "Parent · with Ella, 10 · asked Oct 4". */
const requestDetail = (r: JoinRequest) => {
  const asked = `asked ${shortDate(r.createdAt)}`;
  if (r.role === 'athlete') return `Athlete · Class of ${r.classYear} · ${asked}`;
  if (r.role === 'parent') {
    const who = r.relationship === 'guardian' ? 'Guardian' : 'Parent';
    const kids = r.children?.length
      ? ` · with ${nameList(r.children.map((c) => `${c.firstName}, ${c.age}`))}`
      : '';
    return `${who}${kids} · ${asked}`;
  }
  return `${ROLE_LABEL.teen} · ${asked}`;
};

/** Join requests waiting on the coach: the slow lane. Nothing about the team shows until approved. */
function Approvals({
  teamId,
  waiting,
  onChange,
}: {
  teamId: string;
  /** The roster's request count: when it changes, the queue loads again (and keeps `done`). */
  waiting: number | null;
  onChange: () => void;
}) {
  const styles = useStyles();
  const theme = useTheme();
  const { state, reload } = useApi(() => api.teamJoinRequests(teamId), [teamId, waiting]);
  const [error, setError] = useState<string | null>(null);
  /** The request being decided, and which way, so only the tapped button says it's busy. */
  const [deciding, setDeciding] = useState<{ id: string; decision: Decision } | null>(null);
  /** The last decision, e.g. "Kai Brooks is on the team." Outside the list, so it outlives the last row. */
  const [done, setDone] = useState<{ text: string; approved: boolean } | null>(null);

  const decide = (r: JoinRequest, decision: Decision) => {
    setDeciding({ id: r.id, decision });
    setError(null);
    setDone(null);
    return api.decideJoinRequest(r.id, decision).then(
      () => {
        setDeciding(null);
        setDone({
          text: `${fullName(r.requester)} ${decision === 'approve' ? 'is on the team' : 'was declined'}.`,
          approved: decision === 'approve',
        });
        reload();
        onChange();
      },
      (e: unknown) => {
        setError(describeError(e));
        setDeciding(null);
      },
    );
  };
  const busy = (r: JoinRequest, decision: Decision) =>
    deciding?.id === r.id && deciding.decision === decision;
  return (
    <Async state={state} onRetry={reload}>
      {(requests) => (
        <LitBorder contentStyle={styles.panel}>
          <View style={styles.between}>
            <Text variant="display" size="sm" accessibilityRole="header">
              Asking to join
            </Text>
            {requests.length > 0 && (
              <Pill label={`${requests.length} waiting`} tone="attention" caps={false} />
            )}
          </View>
          {requests.length === 0 && !done && (
            <Text variant="small" color="muted" style={styles.ruled}>
              Nobody is asking to join right now.
            </Text>
          )}
          {requests.map((r) => (
            <View key={r.id} style={[styles.request, styles.ruled]}>
              <PersonLine
                name={fullName(r.requester)}
                uri={r.requester.avatarUrl}
                detail={requestDetail(r)}
                top={false}
                gutter={false}
              />
              <View style={styles.buttons}>
                <Button
                  label={busy(r, 'decline') ? 'Declining…' : 'Decline'}
                  variant="secondary"
                  size="sm"
                  stretch
                  disabled={deciding !== null}
                  accessibilityLabel={`Decline ${fullName(r.requester)}`}
                  onPress={() => decide(r, 'decline')}
                />
                <Button
                  label={busy(r, 'approve') ? 'Approving…' : 'Approve'}
                  icon="check"
                  size="sm"
                  stretch
                  disabled={deciding !== null}
                  accessibilityLabel={`Approve ${fullName(r.requester)}`}
                  onPress={() => decide(r, 'approve')}
                />
              </View>
            </View>
          ))}
          {done && (
            <View style={[styles.done, styles.ruled]} accessibilityLiveRegion="polite">
              <Icon
                name={done.approved ? 'check' : 'close'}
                size={20}
                strokeWidth={2.6}
                color={done.approved ? theme.stage.good : theme.text.muted}
              />
              <Text variant="label" weight="semibold" style={styles.grow}>
                {done.text}
              </Text>
            </View>
          )}
          {error && <ErrorText>{error}</ErrorText>}
        </LitBorder>
      )}
    </Async>
  );
}

function RemoveButton({ member, myId }: { member: TeamMember; myId: string | undefined }) {
  if (member.user.id === myId) return null;
  return (
    <Button
      label="Remove"
      variant="ghost"
      size="sm"
      accessibilityLabel={`Remove ${fullName(member.user)}`}
      onPress={() => router.push({ pathname: '/team/remove', params: { userId: member.user.id } })}
    />
  );
}

/** Athlete id to what they share with families. Only loaded for parents (see `TeamScreen`). */
type FamilyContacts = ReadonlyMap<string, SharedContact>;

function Members({
  roster,
  tab,
  familyContacts,
}: {
  roster: TeamRoster;
  tab: Tab;
  familyContacts: FamilyContacts | null;
}) {
  const { me } = useRole();
  const manage = roster.canManage;
  /** A coach's remove button, or "You" on your own row; graduates carry an "Alum" badge. */
  const right = (m: TeamMember) =>
    manage ? (
      <RemoveButton member={m} myId={me?.id} />
    ) : isAlumMember(m) ? (
      <Pill label={m.user.id === me?.id ? 'You · Alum' : 'Alum'} caps={false} />
    ) : m.user.id === me?.id ? (
      <Pill label="You" caps={false} />
    ) : m.user.role === 'coach' ? (
      <Pill label="Coach" tone="attention" caps={false} />
    ) : null;
  const count = (tab === 'families' ? roster.parents : roster[tab]).length;
  // The roster's section label, as the athlete view shows it; the coach's list follows the tabs.
  const heading = !manage && <SectionLabel>{`${TAB_LABEL[tab]} · ${count}`}</SectionLabel>;

  if (tab === 'families') {
    if (!roster.parents.length) return <Empty what="families" />;
    return (
      <View>
        {heading}
        {roster.parents.map((p, i) => (
          <View key={p.user.id}>
            <PersonLine
              name={fullName(p.user)}
              uri={p.user.avatarUrl}
              detail={
                p.children.length > 0
                  ? `Parent of ${nameList(p.children.map((c) => c.firstName))}`
                  : joinedLine(p)
              }
              right={right(p)}
              top={i > 0}
              onPress={() => openProfile(p.user.id)}
            >
              {manage && p.children.length > 0 && (
                <Text variant="small" color="muted">
                  {joinedLine(p)}
                </Text>
              )}
              {/* Only the team's own coaches get these; the API sends null to everyone else. */}
              {p.contact && <ContactLinks contact={p.contact} ownerId={p.user.id} />}
            </PersonLine>
            {/* A child's profile: run by the parent, seen only by the team and family (PRD §2). */}
            {p.children.map((c) => (
              <PersonLine
                key={c.id}
                name={c.firstName}
                lead
                detail={`Profile run by ${fullName(p.user)}`}
                right={<Pill label="Team and family only" caps={false} />}
              />
            ))}
          </View>
        ))}
      </View>
    );
  }

  if (tab === 'athletes') {
    if (!roster.athletes.length) return <Empty what="athletes" />;
    return (
      <View>
        {heading}
        {roster.athletes.map((a, i) => (
          <PersonLine
            key={a.user.id}
            name={fullName(a.user)}
            uri={a.user.avatarUrl}
            detail={isAlumMember(a) && manage ? `Alum · ${joinedLine(a)}` : joinedLine(a)}
            right={right(a)}
            top={i > 0}
            onPress={() => openProfile(a.user.id)}
          >
            {familyContacts && (
              <AthleteContact contact={familyContacts.get(a.user.id)} ownerId={a.user.id} />
            )}
          </PersonLine>
        ))}
      </View>
    );
  }

  const list = roster[tab];
  if (!list.length) return <Empty what={tab} />;
  return (
    <View>
      {heading}
      {list.map((m, i) => (
        <PersonLine
          key={m.user.id}
          name={fullName(m.user)}
          uri={m.user.avatarUrl}
          lead={m.user.role === 'coach'}
          detail={joinedLine(m)}
          right={right(m)}
          top={i > 0}
          onPress={() => openProfile(m.user.id)}
        />
      ))}
    </View>
  );
}

/** What a parent sees under an athlete: the contacts the athlete shares with families (PRD F4). */
function AthleteContact({
  contact,
  ownerId,
}: {
  contact: SharedContact | undefined;
  ownerId: string;
}) {
  if (!contact || !hasContact(contact)) {
    return (
      <Text variant="small" color="muted">
        Hasn’t shared contact details with families
      </Text>
    );
  }
  return <ContactLinks contact={contact} ownerId={ownerId} />;
}

function Empty({ what }: { what: string }) {
  return (
    <Gutter>
      <Text variant="small" color="secondary">
        No {what} on the team yet.
      </Text>
    </Gutter>
  );
}

const ORDER: Tab[] = ['families', 'athletes', 'coaches', 'teens'];

/** The roster's groups for the read-only view: the picked one first, then any others with people. */
const sections = (r: TeamRoster, first: Tab): Tab[] => [
  first,
  ...ORDER.filter((s) => s !== first && (s === 'families' ? r.parents : r[s]).length > 0),
];

function CoachTools() {
  const styles = useStyles();
  return (
    <View style={styles.tools}>
      <ToolTile icon="qr" label="QR code" onPress={() => router.push('/team/qr')} />
      <ToolTile icon="plus" label="Add a coach" onPress={() => router.push('/team/add-coach')} />
      <ToolTile icon="edit" label="Edit team" onPress={() => router.push('/team/edit')} />
    </View>
  );
}

/**
 * "/team": the roster for everyone on the team, grouped by role. Graduated athletes (alumni) stay
 * on the roster with an "Alum" badge. Without a team, athletes, parents and teens are offered
 * "Join a team" (joining is optional, open community §2). Coaches also get join approvals,
 * removing members, the QR code, adding coaches and editing the team. Families' contact details
 * reach the team's coaches only; parents see the contacts each athlete shares with families; teens
 * never see anyone's (PRD §6).
 */
export default function TeamScreen() {
  const styles = useStyles();
  const { role } = useRole();
  const teamId = useTeamId();
  const [tab, setTab] = useState<Tab>('athletes');
  const roster = useApi(() => (teamId ? api.roster(teamId) : Promise.resolve(null)), [teamId]);
  // Athletes' family contacts come from their own route, for parents only: the roster itself
  // never carries them, so nobody else (teens included) is ever sent one.
  const parent = role === 'parent';
  const contacts = useApi(
    () =>
      teamId && parent
        ? api
            .athleteContacts(teamId)
            .then((list): FamilyContacts => new Map(list.map((a) => [a.athlete.id, a.contact])))
        : Promise.resolve(null),
    [teamId, parent],
  );
  // Back from removing someone or editing the team, or after an athlete changed what they share.
  useFocusEffect(roster.reload);
  useFocusEffect(contacts.reload);
  // Shown only once loaded: while loading, or if loading fails, the roster shows without them
  // rather than wrongly saying an athlete shares nothing.
  const familyContacts = contacts.state.status === 'ready' ? contacts.state.data : null;

  const loaded = roster.state.status === 'ready' ? roster.state.data : null;
  const waiting = loaded?.pendingRequestCount ?? 0;
  // The roster carries the team's colour: from here on it lights the app's edges and ground.
  useLightTeam(loaded ? loaded.team.color : undefined);
  const title = loaded ? loaded.team.name : 'Your team';

  return (
    <Screen
      eyebrow={loaded ? loaded.team.college.name : 'Team'}
      title={title}
      accent={title.split(' ').pop()}
      right={
        waiting > 0 && (
          <View style={styles.topRight}>
            <Pill label={`${waiting} to approve`} tone="attention" caps={false} />
          </View>
        )
      }
    >
      <Async state={roster.state} onRetry={roster.reload}>
        {(r) =>
          !r || !teamId ? (
            <Gutter>{canAskToJoinTeam(role) ? <JoinTeam /> : <NoTeam />}</Gutter>
          ) : (
            <>
              {r.canManage && (
                <Gutter>
                  <CoachTools />
                  <Approvals
                    teamId={teamId}
                    waiting={r.pendingRequestCount}
                    onChange={roster.reload}
                  />
                </Gutter>
              )}
              <Gutter>
                <Segmented
                  label="Roster"
                  value={tab}
                  onChange={setTab}
                  options={[
                    { value: 'athletes', label: `Athletes ${r.athletes.length}` },
                    { value: 'families', label: `Families ${r.parents.length}` },
                    { value: 'coaches', label: `Coaches ${r.coaches.length}` },
                    ...(r.teens.length
                      ? [{ value: 'teens' as const, label: `Teens ${r.teens.length}` }]
                      : []),
                  ]}
                />
              </Gutter>
              {r.canManage ? (
                <Members roster={r} tab={tab} familyContacts={familyContacts} />
              ) : (
                // Everyone else reads the whole team: the picked group first, then the rest.
                sections(r, tab).map((s) => (
                  <Members key={s} roster={r} tab={s} familyContacts={familyContacts} />
                ))
              )}
              {role === 'teen' && (
                <Gutter>
                  <StatusNote icon="lock" tone="neutral">
                    Contact details stay private between athletes, families and coaches.
                  </StatusNote>
                </Gutter>
              )}
              {parent && (
                <Gutter>
                  <Button
                    label="Leave team"
                    variant="secondary"
                    size="sm"
                    onPress={() => router.push('/team/leave')}
                  />
                </Gutter>
              )}
            </>
          )
        }
      </Async>
    </Screen>
  );
}

const useStyles = makeStyles((t) => ({
  grow: { flex: 1 },
  topRight: { alignSelf: 'flex-start', paddingTop: spacing.xs },
  panel: { padding: spacing.md, gap: spacing.snug },
  between: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  ruled: { borderTopWidth: 1, borderTopColor: t.hairline, paddingTop: spacing.snug },
  request: { gap: spacing.snug },
  buttons: { flexDirection: 'row', gap: spacing.snug },
  done: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  tools: { flexDirection: 'row', gap: spacing.sm },
}));
