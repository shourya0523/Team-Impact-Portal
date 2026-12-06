import { router } from 'expo-router';
import { useEffect, type ReactNode } from 'react';
import { useWindowDimensions, View } from 'react-native';
import {
  type CardFace,
  type ChildProfile,
  type PersonProfile,
  type Profile,
  sportLine,
  type TeamSummary,
  type TeenProfile,
} from '@team-impact/contracts';
import { layout, spacing } from '@team-impact/ui-tokens';
import { api, track } from '@/api';
import { ContactRows, hasContact } from '@/components/contact';
import { KIND_LABEL, ROLE_LABEL } from '@/components/format';
import { ReportButton } from '@/components/Report';
import { Async, Chip, Gutter, Info, Screen, SectionLabel } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { useRole } from '@/navigation/role';
import { AthleteCard } from '@team-impact/ui-primitives/native';
import { CardStage } from '@/components/card-stage';
import { toCardData, type CardContact } from '@/components/cardData';
import { AccentTitle, HintPill, NavRow } from '@/components/stage';
import {
  GlassPanel,
  makeStyles,
  Pill,
  RingAvatar,
  Text,
  useLightTeam,
  useReducedMotion,
  useStage,
} from '@/ui';
import { teamLabel } from './teamLabel';

/** Crest sizes in the mock-ups: beside a profile's name, a child's centred crest, a team row. */
const HEAD_CREST = 72;
const CHILD_CREST = 120;
const TEAM_CREST = layout.avatar.md;
/** The profile's card as wide as the mock-up draws it. */
const HERO_WIDTH = 290;

/** A profile's badges: alumni (a status of athletes), mentoring, hiring, Team IMPACT alum. */
const personBadges = (p: PersonProfile) =>
  [
    p.alumni ? 'Alum' : null,
    p.teamImpactAlum ? 'Team IMPACT alum' : null,
    p.openToMentoring ? 'Open to mentoring' : null,
    p.openToHiring ? 'Open to hiring' : null,
  ].filter((b): b is string => b !== null);

function Section({ label, children }: { label: string; children: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.section}>
      <SectionLabel>{label}</SectionLabel>
      <View>{children}</View>
    </View>
  );
}

/**
 * The teams on a profile (mock-up "Team" row): the team's crest, its name as the card says it and
 * its sport. Opens the Team tab when it's your team; otherwise there is nowhere to go.
 */
function Teams({ teams }: { teams: TeamSummary[] }) {
  const { me } = useRole();
  if (teams.length === 0) return null;
  return (
    <Section label="Team">
      {teams.map((t) => {
        const name = teamLabel(t);
        const mine = !!me?.teamIds.includes(t.id);
        return (
          <NavRow
            key={t.id}
            left={<RingAvatar name={name} size={TEAM_CREST} lead />}
            title={name}
            sub={sportLine(t)}
            top={false}
            onPress={mine ? () => router.navigate('/team') : undefined}
          />
        );
      })}
    </Section>
  );
}

/** Crest, eyebrow, the name with the surname in the accent, and one pill (mock-up `profhead`). */
function Head({
  first,
  last,
  eyebrow,
  pill,
  badges = [],
  photoUrl,
}: {
  first: string;
  last: string;
  eyebrow: string;
  pill: string;
  /** Extra pills after the first: "Alum", "Team IMPACT alum", "Open to mentoring". */
  badges?: string[];
  photoUrl?: string | null;
}) {
  const styles = useStyles();
  const stage = useStage();
  return (
    <View style={styles.head}>
      <RingAvatar name={`${first} ${last}`} size={HEAD_CREST} uri={photoUrl} lead />
      <View style={styles.headText}>
        <Text variant="eyebrow" style={{ color: stage.accent }}>
          {eyebrow}
        </Text>
        <AccentTitle title={`${first} ${last}`} accent={last} />
        <View style={styles.pills}>
          <Pill label={pill} />
          {badges.map((b) => (
            <Pill key={b} label={b} caps={false} />
          ))}
        </View>
      </View>
    </View>
  );
}

/** The profile's published card on the stage, with the flip hint (mock-up `stage` + `fliphint`). */
function ProfileCard({ face, contact }: { face: CardFace; contact?: CardContact }) {
  const { width } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  return (
    <View>
      <CardStage>
        <AthleteCard
          athlete={toCardData(face, contact)}
          width={Math.min(width - spacing.md * 2, HERO_WIDTH)}
          reduceMotion={reduceMotion}
        />
      </CardStage>
      <HintPill>Tap or swipe the card to see the back.</HintPill>
    </View>
  );
}

function Person({ p }: { p: PersonProfile }) {
  const styles = useStyles();
  // The profile has loaded by the time this renders, so this logs once per card shown.
  useEffect(() => {
    if (p.card) {
      track({ name: 'card.viewed', properties: { cardId: p.card.id }, subjectId: p.user.id });
    }
  }, [p.card?.id, p.user.id]);
  const role = p.user.role;
  // An alum's pill says when and where they are: "CLASS OF 2019 · BOSTON".
  const pill =
    p.alumni && p.card?.classYear
      ? [`Class of ${p.card.classYear}`, p.card.city].filter(Boolean).join(' · ')
      : ROLE_LABEL[role];
  return (
    <>
      <Head
        first={p.user.firstName}
        last={p.user.lastName}
        eyebrow={p.alumni ? 'Alum' : 'Profile'}
        pill={pill}
        badges={personBadges(p)}
        photoUrl={p.user.avatarUrl}
      />
      {/* A recruiter's profile sits under their company (PRD §2). */}
      {p.company && (
        <Gutter>
          <Text variant="small" color="secondary">
            Recruiter at {p.company.name}
          </Text>
        </Gutter>
      )}
      {/* An athlete's published Impact Card is the hero; the API sends it only to viewers allowed
          to see it (never for a child or teen profile), and contacts only where they are shared. */}
      {p.card && <ProfileCard face={p.card} contact={p.contact} />}
      {hasContact(p.contact) && (
        <Section label="Contact">
          <ContactRows contact={p.contact} ownerId={p.user.id} />
        </Section>
      )}
      <Teams teams={p.teams} />
      {p.communities.length > 0 && (
        <Section label="Communities">
          <View style={styles.chips}>
            {p.communities.map((c) => (
              <Chip
                key={c.id}
                label={`${c.name} · ${KIND_LABEL[c.kind]}`}
                selected={false}
                onPress={() =>
                  router.push({ pathname: '/me/communities/[id]', params: { id: c.id } })
                }
              />
            ))}
          </View>
        </Section>
      )}
    </>
  );
}

/** A teen's account: visible only to their team, so no contacts, card or communities. */
function Teen({ p }: { p: TeenProfile }) {
  return (
    <>
      <Head
        first={p.user.firstName}
        last={p.user.lastName}
        eyebrow="Profile"
        pill={ROLE_LABEL.teen}
        photoUrl={p.user.avatarUrl}
      />
      <Gutter>
        <Info label="Visible only to the team" icon="lock">
          Never in search or recruiter views.
        </Info>
      </Gutter>
      <Teams teams={p.teams} />
    </>
  );
}

/** Under 13 (mock-up HfProfileChild): run by a parent, visible only to the team and family. */
function Child({ p }: { p: ChildProfile }) {
  const styles = useStyles();
  const stage = useStage();
  return (
    <>
      <View style={styles.child}>
        <RingAvatar name={p.firstName} size={CHILD_CREST} uri={p.photoUrl} lead />
        <View style={styles.childName}>
          <Text variant="eyebrow" style={[styles.center, { color: stage.accent }]}>
            Profile
          </Text>
          <View style={styles.centerRow}>
            <AccentTitle title={`${p.firstName}, ${p.age}`} accent={String(p.age)} size="xxl" />
          </View>
          <Text variant="body" color="secondary" style={styles.center}>
            Profile run by {p.parent.firstName} {p.parent.lastName}
          </Text>
        </View>
      </View>
      <Gutter>
        <Info label="Visible only to the team and family" icon="lock">
          Never in search, recruiter views or card exports.
        </Info>
      </Gutter>
      {p.bio && (
        <Section label="Interests">
          <Gutter>
            <GlassPanel style={styles.bio}>
              <Text variant="lead">{p.bio}</Text>
            </GlassPanel>
          </Gutter>
        </Section>
      )}
      <Teams teams={p.team ? [p.team] : []} />
    </>
  );
}

/**
 * Report this person, and block them from the same form (PRD §9). Not on your own profile, and
 * Team Impact staff can be reported but never blocked. Children have no account to report: their
 * parent runs the profile, so it's the parent who can be reported or blocked.
 */
function ProfileReport({ p }: { p: Profile }) {
  const { me } = useRole();
  if (p.kind === 'child' || p.user.id === me?.id) return null;
  const { user } = p;
  return (
    <ReportButton
      quiet
      target={{ kind: 'profile', id: user.id }}
      author={
        user.role === 'staff'
          ? undefined
          : { id: user.id, name: `${user.firstName} ${user.lastName}` }
      }
      // A block hides this profile from you, so there's nothing left to show here.
      onDone={() => router.back()}
    />
  );
}

/**
 * Someone's profile, or a child's, shaped by the API for the viewer (mock-ups HfProfile,
 * HfProfileChild, HfAlumniProfile). `back` names where the back chevron returns. Alumni (a status
 * of athletes) get an "Alum" eyebrow and their class in the pill.
 */
export function ProfileScreen({ id, back }: { id: string; back: string }) {
  const { state } = useApi(() => api.profile(id), [id]);
  const { me } = useRole();
  // Your own profile lists your team with its colour; someone else's never changes your light.
  const own =
    state.status === 'ready' && state.data.kind !== 'child' && state.data.user.id === me?.id;
  useLightTeam(own && state.data.kind !== 'child' ? state.data.teams[0]?.color : undefined);
  const title =
    state.status !== 'ready'
      ? 'Profile'
      : state.data.kind === 'child'
        ? state.data.firstName
        : `${state.data.user.firstName} ${state.data.user.lastName}`;
  return (
    <Screen
      title={title}
      back={back}
      hideTitle
      barRight={state.status === 'ready' && <ProfileReport p={state.data} />}
    >
      <Async state={state}>
        {(p) =>
          p.kind === 'child' ? (
            <Child p={p} />
          ) : p.kind === 'teen' ? (
            <Teen p={p} />
          ) : (
            <Person p={p} />
          )
        }
      </Async>
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  section: { gap: spacing.sm, marginTop: spacing.sm },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.snug + spacing['2xs'],
    paddingHorizontal: spacing.md,
    paddingTop: spacing.snug,
  },
  headText: { flex: 1, alignItems: 'flex-start', gap: spacing.xs },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  child: { alignItems: 'center', gap: spacing.md, paddingTop: spacing.lg },
  childName: { alignItems: 'center', gap: spacing['2xs'], paddingHorizontal: spacing.md },
  centerRow: { alignItems: 'center' },
  center: { textAlign: 'center' },
  bio: { padding: spacing.md },
}));
