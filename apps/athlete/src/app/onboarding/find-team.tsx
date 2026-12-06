import { router } from 'expo-router';
import { useState } from 'react';
import { Linking, TextInput, View } from 'react-native';
import { type College, sportLine, type TeamSummary } from '@team-impact/contracts';
import { layout, radius, spacing, typography } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { Panel, PanelLabel } from '@/components/start/controls';
import { BarAction, Col, FlowTitle, LongButton, StepHead } from '@/components/start/kit';
import { Async, Chip, Screen } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { useRole } from '@/navigation/role';
import { monogram } from '@/theme';
import { Button, Icon, makeStyles, RingAvatar, Text, typeStyle, useTheme } from '@/ui';
import { TopBar } from '@/components/stage';

/**
 * For teams that aren't registered yet (PRD §3, P7). Without a college (nothing matched the
 * search), the email leaves both lines for people to fill in.
 */
const askForTeam = (college?: College) =>
  Linking.openURL(
    `mailto:appdev@teamimpact.org?subject=${encodeURIComponent(
      college ? `Add my team: ${college.name}` : 'Add my team',
    )}&body=${encodeURIComponent(`College: ${college?.name ?? ''}\nSport: `)}`,
  );

/** The sports a college's teams play, in a stable order. */
const sportsOf = (teams: TeamSummary[]) => [...new Set(teams.map((t) => t.sport))].sort();

const SEARCH = 56;
const TILE = 48;
const CREST = layout.avatar.md;

/** The dashed "not here yet" box (mock-up `emptybox`), with a way to ask us to add the team. */
function Notice({ title, body, college }: { title: string; body: string; college?: College }) {
  const styles = useStyles();
  return (
    <View style={styles.notice}>
      <Text variant="lead" weight="semibold">
        {title}
      </Text>
      <Text variant="label" weight="medium" color="muted">
        {body}
      </Text>
      <View style={styles.noticeAction}>
        <Button
          label="Ask us to add your team"
          variant="secondary"
          size="sm"
          icon="mail"
          onPress={() => askForTeam(college)}
        />
      </View>
    </View>
  );
}

/**
 * A college, then the sport step: when its teams play more than one sport, people pick the sport
 * first and only that sport's teams are listed (`GET /teams?collegeId&sport`). With no team on
 * Team IMPACT yet, the dashed box under it says so.
 */
function CollegeCard({ college }: { college: College }) {
  const styles = useStyles();
  const all = useApi(() => api.teams(college.id), [college.id]);
  const [sport, setSport] = useState<string | null>(null);
  const filtered = useApi(
    () => (sport ? api.teams(college.id, sport) : Promise.resolve<TeamSummary[]>([])),
    [college.id, sport],
  );
  const sports = all.state.status === 'ready' ? sportsOf(all.state.data) : [];
  const needsSport = sports.length > 1;
  const { state, reload } = needsSport ? filtered : all;
  const none = state.status === 'ready' && state.data.length === 0 && !(needsSport && !sport);
  return (
    <View style={styles.collegeWrap}>
      <Panel style={styles.college}>
        <View style={styles.collegeHead}>
          <View style={styles.collegeTile} aria-hidden>
            <Text variant="numeral" size="count" accessibilityRole="none">
              {monogram(college.name)}
            </Text>
          </View>
          <View style={styles.grow}>
            <Text variant="lead" weight="semibold">
              {college.name}
            </Text>
            <Async state={all.state} onRetry={all.reload}>
              {(teams) => (
                <Text variant="small" weight="medium" color="muted">
                  {teams.length
                    ? `${teams.length} team${teams.length === 1 ? '' : 's'}`
                    : 'No team on Team IMPACT yet'}
                </Text>
              )}
            </Async>
          </View>
        </View>
        {needsSport && (
          <>
            <PanelLabel>{sport ? 'Your sport' : 'Pick your sport'}</PanelLabel>
            <View accessibilityRole="radiogroup" style={styles.chips}>
              {sports.map((s) => (
                <Chip
                  key={s}
                  label={s}
                  selected={sport === s}
                  onPress={() => setSport(sport === s ? null : s)}
                />
              ))}
            </View>
          </>
        )}
        {needsSport && !sport ? null : (
          <Async state={state} onRetry={reload}>
            {(teams: TeamSummary[]) =>
              teams.map((t) => (
                <View key={t.id} style={styles.teamRow}>
                  <RingAvatar
                    decorative
                    name={t.name}
                    initials={monogram(`${t.college.name.split(' ')[0]} ${t.name}`)}
                    uri={t.logoUrl}
                    size={CREST}
                    lead
                  />
                  <View style={styles.grow}>
                    <Text weight="semibold">{t.name}</Text>
                    <Text variant="small" weight="medium" color="muted">
                      {sportLine(t)}
                    </Text>
                  </View>
                  <Button
                    label="Ask to join"
                    size="sm"
                    accessibilityLabel={`Ask to join ${t.name}`}
                    onPress={() =>
                      router.push({
                        pathname: '/onboarding/request',
                        params: {
                          teamId: t.id,
                          teamName: `${t.college.name.split(' ')[0]} ${t.name}`,
                          division: t.division ?? '',
                          teamColor: t.color ?? '',
                          teamLogo: t.logoUrl ?? '',
                        },
                      })
                    }
                  />
                </View>
              ))
            }
          </Async>
        )}
      </Panel>
      {none && (
        <Notice
          title={`${sport ?? 'Your sport'} at ${college.name} isn’t on Team IMPACT yet`}
          body="Ask the coach to contact Team IMPACT. You can request to join once the team is set up."
          college={college}
        />
      )}
    </View>
  );
}

/**
 * "/onboarding/find-team": search your college, then pick your team (mock-up HfFindTeam). Only
 * live teams are listed; nothing about a team shows until a coach says yes.
 */
export default function FindTeam() {
  const styles = useStyles();
  const theme = useTheme();
  const [query, setQuery] = useState('');
  const colleges = useApi(() => api.colleges());
  const isParent = useRole().role === 'parent';
  return (
    <Screen
      flush
      title="Find your team"
      bar={
        <TopBar
          back="Back"
          logo
          right={
            <BarAction icon="qr" label="Scan QR instead" onPress={() => router.push('/scan')} />
          }
        />
      }
    >
      <View style={styles.page}>
        <StepHead step={1} total={3} />
        <FlowTitle text={isParent ? 'Find your child’s team' : 'Find your team'} accent="team" />
        <Col>
          <View style={styles.search}>
            <Icon name="search" size={22} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Your college"
              placeholderTextColor={theme.field.placeholder}
              accessibilityLabel="Your college"
              autoCorrect={false}
              style={styles.searchInput}
            />
          </View>
        </Col>
        <View style={styles.list}>
          <Async state={colleges.state} onRetry={colleges.reload}>
            {(list) => {
              const q = query.trim();
              const matches = list.filter((x) => x.name.toLowerCase().includes(q.toLowerCase()));
              if (matches.length) return matches.map((x) => <CollegeCard key={x.id} college={x} />);
              return (
                <Notice
                  title={q ? `No college matches “${q}”` : 'No colleges on Team IMPACT yet'}
                  body={
                    q
                      ? 'Check the spelling, or try the college’s short name. If it isn’t here, its teams aren’t on Team IMPACT yet.'
                      : 'Once a college’s teams join, you’ll find them here.'
                  }
                />
              );
            }}
          </Async>
        </View>
        <Col style={styles.after}>
          <Text variant="small" weight="medium" color="muted">
            Nothing about a team shows until a coach says yes. Have the coach’s QR code? Scanning it
            gets you in straight away.
          </Text>
          <LongButton
            label="Have a QR code from the coach? Scan it"
            icon="qr"
            onPress={() => router.push('/scan')}
          />
        </Col>
      </View>
    </Screen>
  );
}

const useStyles = makeStyles((t) => ({
  page: { gap: spacing.md },
  search: {
    height: SEARCH,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.snug,
    paddingHorizontal: spacing.md,
    borderRadius: radius.box,
    borderWidth: 1,
    borderColor: t.field.border,
    backgroundColor: t.field.bg,
  },
  searchInput: {
    ...typeStyle(typography.lead, 'medium'),
    lineHeight: undefined,
    flex: 1,
    height: SEARCH,
    color: t.text.primary,
  },
  list: { gap: spacing.snug },
  collegeWrap: { gap: spacing.sm + spacing['2xs'] },
  college: { gap: spacing.snug, padding: spacing.snug + spacing['2xs'] },
  collegeHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.snug },
  collegeTile: {
    width: TILE,
    height: TILE,
    borderRadius: radius.box,
    backgroundColor: t.stage.tile,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grow: { flex: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  teamRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.snug,
    paddingTop: spacing.snug,
    borderTopWidth: 1,
    borderTopColor: t.hairline,
  },
  notice: {
    marginHorizontal: spacing.md,
    padding: spacing.md,
    gap: spacing.sm,
    borderRadius: radius.box,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: t.stage.ring,
  },
  noticeAction: { alignItems: 'stretch', marginTop: spacing.xs },
  after: { marginTop: spacing.xs },
}));
