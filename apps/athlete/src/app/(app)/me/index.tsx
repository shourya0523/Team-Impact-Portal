import { router, type Href } from 'expo-router';
import { View } from 'react-native';
import { hasImpactCard, type MyCard } from '@team-impact/contracts';
import { spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { ROLE_LABEL } from '@/components/format';
import { MiniCard } from '@/components/card-stage';
import { MeHeader } from '@/components/me/MeHeader';
import { teamLabel } from '@/components/me/teamLabel';
import { NavRow } from '@/components/stage';
import { Gutter, Screen, Segmented, SectionLabel } from '@/components/ui';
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

/**
 * "/me": every role has this tab (mock-up HfMe). The photo header says who you are; then your
 * card (card holders), the places to go for your role, Appearance, and sign out.
 */
export default function Me() {
  const styles = useStyles();
  const { role, me, setRole, setMe } = useRole();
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
  if (role !== 'recruiter') {
    rows.push({ icon: 'eye', title: 'Privacy and search', href: '/me/privacy' });
    rows.push({ icon: 'people', title: 'My communities', href: '/me/communities' });
  }
  if (role === 'athlete' || role === 'alumni_athlete' || role === 'alumni_mentor')
    rows.push({ icon: 'star', title: 'Browse alumni', href: '/me/alumni' });
  if (role === 'alumni_athlete')
    rows.push({
      icon: 'card',
      title: 'Claim a pre-built card',
      sub: 'Alumni athletes',
      href: '/card/claim',
    });
  rows.push({ icon: 'flag', title: 'Notifications, blocked, delete account', href: '/me/safety' });

  // withAnchor: a row that jumps into another tab loads that tab's main screen beneath it.
  const go = (href: Href) => router.push(href, { withAnchor: true });
  const line = [
    team ? teamLabel(team) : person?.company?.name,
    card ? `Class of ${card.classYear}` : undefined,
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
            // Clear the session cookie too; go to the landing page even if the API is down.
            void api.signOut().catch(() => undefined);
            setMe(null);
            setRole(null);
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
