import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import {
  canBeTeamImpactAlum,
  canOfferMentoringOrHiring,
  hasImpactCard,
  type MyCard,
  type UpdateMeRequest,
} from '@team-impact/contracts';
import { spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { describeError } from '@/api/errors';
import { ROLE_LABEL } from '@/components/format';
import { MiniCard } from '@/components/card-stage';
import { MeHeader } from '@/components/me/MeHeader';
import { teamLabel } from '@/components/me/teamLabel';
import { NavRow } from '@/components/stage';
import { SwitchRow } from '@/components/SwitchRow';
import { canAskToJoinTeam } from '@/components/team';
import { ErrorText, Gutter, Screen, Segmented, SectionLabel } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { useRole } from '@/navigation/role';
import { makeStyles, useLightTeam, useThemePreference, type IconName } from '@/ui';

const THEME_OPTIONS = [
  { value: 'system' as const, label: 'System' },
  { value: 'light' as const, label: 'Light' },
  { value: 'dark' as const, label: 'Dark' },
];

type Row = { icon: IconName; title: string; sub?: string; href: Href };

/** "Published · open to recruiting", "Not published", "Not built yet". */
const cardStatus = (card: MyCard | null) =>
  !card
    ? 'Not built yet'
    : !card.visibility.published
      ? 'Not published'
      : card.visibility.openToRecruiting
        ? 'Published · open to recruiting'
        : 'Published';

type Flag = 'openToMentoring' | 'openToHiring' | 'teamImpactAlum';

/**
 * Open to mentoring / hiring (adults but staff) and "I was a Team IMPACT kid" (everyone but
 * staff): saved on each tap. They decide the people directory's filters and the badges.
 */
function CommunitySwitches() {
  const styles = useStyles();
  const { me, setMe } = useRole();
  const [busy, setBusy] = useState<Flag | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!me) return null;
  const offer = canOfferMentoringOrHiring(me.role);
  const alum = canBeTeamImpactAlum(me.role);
  if (!offer && !alum) return null;
  const set = (key: Flag, on: boolean) => {
    setBusy(key);
    setError(null);
    const body: UpdateMeRequest = { [key]: on };
    api
      .updateMe(body)
      .then(setMe, (e: unknown) => setError(describeError(e)))
      .finally(() => setBusy(null));
  };
  return (
    <View style={styles.appearance}>
      <SectionLabel>In the community</SectionLabel>
      <View>
        {offer && (
          <SwitchRow
            bleed
            label="Open to mentoring"
            detail="Shows you under Mentoring in the people directory."
            value={me.openToMentoring}
            disabled={busy !== null}
            onChange={(on) => set('openToMentoring', on)}
          />
        )}
        {offer && (
          <SwitchRow
            bleed
            label="Open to hiring"
            detail="Shows you under Hiring in the people directory."
            value={me.openToHiring}
            disabled={busy !== null}
            onChange={(on) => set('openToHiring', on)}
          />
        )}
        {alum && (
          <SwitchRow
            bleed
            label="I was a Team IMPACT kid"
            detail="A Team IMPACT alum badge on your profile and card."
            value={me.teamImpactAlum}
            disabled={busy !== null}
            onChange={(on) => set('teamImpactAlum', on)}
          />
        )}
      </View>
      {error && (
        <Gutter>
          <ErrorText>{error}</ErrorText>
        </Gutter>
      )}
    </View>
  );
}

/**
 * "/me": every role has this tab (mock-up HfMe). The photo header says who you are; then your
 * card (card holders), the places to go for your role, Appearance, and sign out.
 */
export default function Me() {
  const styles = useStyles();
  const { role, me, signOut } = useRole();
  const { preference, setPreference } = useThemePreference();
  const holder = !!role && hasImpactCard(role);
  // Your own profile names your team (or a recruiter's company); your card gives the photo, class
  // and status. Both are what the API already shows you about yourself.
  const profile = useApi(() => (me ? api.profile(me.id) : Promise.resolve(null)), [me?.id]);
  const mine = useApi(() => (holder ? api.myCard() : Promise.resolve(null)), [holder]);
  const person =
    profile.state.status === 'ready' && profile.state.data?.kind === 'person'
      ? profile.state.data
      : null;
  const card = mine.state.status === 'ready' ? (mine.state.data?.card ?? null) : null;
  const team = person?.teams[0] ?? card?.team ?? null;
  useLightTeam(profile.state.status === 'ready' ? (team?.color ?? null) : undefined);

  const rows: Row[] = [{ icon: 'edit', title: 'Edit my profile', href: '/me/edit' }];
  if (role === 'athlete')
    rows.push({ icon: 'shield', title: 'Contacts and recruiting', href: '/me/recruiting' });
  if (role !== 'recruiter')
    rows.push({ icon: 'eye', title: 'Privacy and search', href: '/me/privacy' });
  // Everyone, recruiters included, joins and starts communities.
  rows.push({ icon: 'people', title: 'My communities', href: '/me/communities' });
  // The people directory replaces "Browse alumni"; recruiters use search and lists instead.
  if (role !== 'recruiter')
    rows.push({
      icon: 'search',
      title: 'People',
      sub: 'Alumni, mentors, people hiring',
      href: '/me/people',
    });
  // Joining a team is optional and never forced at sign-up (open community §2).
  if (canAskToJoinTeam(role) && me?.teamIds.length === 0)
    rows.push({
      icon: 'team',
      title: 'Join a team',
      sub: 'Ask to join, or scan the coach’s QR code',
      href: '/onboarding/find-team',
    });
  rows.push({ icon: 'flag', title: 'Notifications, blocked, delete account', href: '/me/safety' });

  // withAnchor: a row that jumps into another tab loads that tab's main screen beneath it.
  const go = (href: Href) => router.push(href, { withAnchor: true });
  const line = [
    team ? teamLabel(team) : person?.company?.name,
    card?.classYear ? `Class of ${card.classYear}` : undefined,
    me?.teamImpactAlum ? 'Team IMPACT alum' : undefined,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    // The photo header runs to the top edge: an empty bar keeps the screen from drawing its own
    // title, and the header takes back the room the screen leaves under a bar.
    <Screen title="Me" bar={<View />}>
      <View style={styles.bleed}>
        {me && role && (
          <MeHeader
            firstName={me.firstName}
            lastName={me.lastName}
            role={ROLE_LABEL[role]}
            line={line || undefined}
            photoUrl={card?.photoUrl}
          />
        )}
        <View style={styles.rows}>
          {holder && mine.state.status === 'ready' && (
            <NavRow
              left={
                <MiniCard
                  number={card?.jerseyNumber}
                  surname={card?.lastName ?? me?.lastName ?? ''}
                  photoUrl={card?.photoUrl}
                />
              }
              title="My Impact Card"
              sub={cardStatus(card)}
              top={false}
              onPress={() => go('/card')}
            />
          )}
          {rows.map((r) => (
            <NavRow
              key={r.title}
              icon={r.icon}
              title={r.title}
              sub={r.sub}
              onPress={() => go(r.href)}
            />
          ))}
        </View>
        <CommunitySwitches />
        <View style={styles.appearance}>
          <SectionLabel>Appearance</SectionLabel>
          <Gutter>
            <Segmented
              label="Appearance"
              options={THEME_OPTIONS}
              value={preference}
              onChange={setPreference}
            />
          </Gutter>
        </View>
        <NavRow
          icon="logout"
          title="Sign out / switch role"
          quiet
          onPress={() => {
            // End the session too; go to the landing page even if the API is down.
            void signOut();
            router.replace('/welcome');
          }}
        />
      </View>
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  bleed: { marginTop: spacing.none - spacing.md },
  rows: { marginTop: spacing.snug },
  appearance: { gap: spacing.sm, paddingTop: spacing.md, paddingBottom: spacing.md },
}));
