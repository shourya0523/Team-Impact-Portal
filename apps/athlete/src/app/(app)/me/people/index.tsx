import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { TextInput, View } from 'react-native';
import type { PersonListing } from '@team-impact/contracts';
import { layout, radius, spacing, typography } from '@team-impact/ui-tokens';
import { api } from '@/api';
import type { PeopleSearch } from '@/api/people';
import { ROLE_LABEL } from '@/components/format';
import { teamLabel } from '@/components/me/teamLabel';
import { PersonLine } from '@/components/team/kit';
import {
  Async,
  Chip,
  EmptyState,
  Gutter,
  PageFooter,
  RefreshError,
  ScreenList,
} from '@/components/ui';
import { usePaged } from '@/hooks/usePaged';
import { Icon, Input, makeStyles, Pill, typeStyle, useTheme } from '@/ui';

type Switch = 'alumni' | 'mentoring' | 'hiring' | 'teamImpactAlum';

const SWITCHES: { key: Switch; label: string }[] = [
  { key: 'alumni', label: 'Alumni' },
  { key: 'mentoring', label: 'Mentoring' },
  { key: 'hiring', label: 'Hiring' },
  { key: 'teamImpactAlum', label: 'Team IMPACT alum' },
];

/** Typing settles for this long before the directory is asked again. */
const SETTLE_MS = 300;

/** A value that follows `value` once it has stopped changing for `ms`. */
const useSettled = <T,>(value: T, ms = SETTLE_MS) => {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return settled;
};

/** The badges a row carries, in the order the filters list them. */
const badges = (p: PersonListing) =>
  [
    p.alumni ? 'Alum' : null,
    p.openToMentoring ? 'Mentoring' : null,
    p.openToHiring ? 'Hiring' : null,
    p.teamImpactAlum ? 'Team IMPACT alum' : null,
  ].filter((b): b is string => b !== null);

/** "Athlete · Class of 2022 · Tufts Women's Soccer · Boston". */
const detail = (p: PersonListing) =>
  [
    ROLE_LABEL[p.user.role],
    p.classYear ? `Class of ${p.classYear}` : null,
    p.teams[0] ? teamLabel(p.teams[0]) : null,
    p.city,
  ]
    .filter(Boolean)
    .join(' · ');

type Row = PersonListing & { id: string };

/**
 * "/me/people": the people directory (open community §4), which replaced "Browse alumni". Search
 * by name, narrow with the Alumni / Mentoring / Hiring / Team IMPACT alum chips and by sport or
 * city; each row opens the person's profile. Adults only: the API never lists teens, children,
 * hidden or suspended accounts, or anyone across a block. Recruiters don't get this screen.
 */
export default function People() {
  const styles = useStyles();
  const theme = useTheme();
  const [query, setQuery] = useState('');
  const [sport, setSport] = useState('');
  const [city, setCity] = useState('');
  const [on, setOn] = useState<Record<Switch, boolean>>({
    alumni: false,
    mentoring: false,
    hiring: false,
    teamImpactAlum: false,
  });
  const typed = useSettled({ q: query.trim(), sport: sport.trim(), city: city.trim() });
  const search: PeopleSearch = {
    ...(typed.q && { q: typed.q }),
    ...(typed.sport && { sport: typed.sport }),
    ...(typed.city && { city: typed.city }),
    ...Object.fromEntries(SWITCHES.filter((s) => on[s.key]).map((s) => [s.key, 'true'])),
  };
  const key = JSON.stringify(search);
  const people = usePaged<Row>(
    (cursor) =>
      api.people(search, cursor).then((page) => ({
        nextCursor: page.nextCursor,
        items: page.items.map((p) => ({ ...p, id: p.user.id })),
      })),
    [key],
  );
  const filtered = key !== '{}';

  return (
    <ScreenList
      back="Me"
      eyebrow="Me"
      title="People"
      accent="People"
      bleed
      data={people.state.status === 'ready' ? people.state.data : []}
      renderItem={(p) => (
        <PersonLine
          name={`${p.user.firstName} ${p.user.lastName}`}
          uri={p.user.avatarUrl}
          detail={detail(p)}
          onPress={() => router.push({ pathname: '/me/people/[id]', params: { id: p.user.id } })}
        >
          {badges(p).length > 0 && (
            <View style={styles.badges}>
              {badges(p).map((b) => (
                <Pill key={b} label={b} caps={false} />
              ))}
            </View>
          )}
        </PersonLine>
      )}
      top={
        <Gutter gap="snug">
          <View style={styles.search}>
            <Icon name="search" size={22} color={theme.text.muted} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search by name"
              placeholderTextColor={theme.field.placeholder}
              accessibilityLabel="Search people by name"
              autoCorrect={false}
              style={styles.input}
            />
          </View>
          <View style={styles.chips}>
            {SWITCHES.map((s) => (
              <Chip
                key={s.key}
                label={s.label}
                selected={on[s.key]}
                onPress={() => setOn((cur) => ({ ...cur, [s.key]: !cur[s.key] }))}
              />
            ))}
          </View>
          <View style={styles.pair}>
            <View style={styles.half}>
              <Input label="Sport" value={sport} onChangeText={setSport} placeholder="Soccer" />
            </View>
            <View style={styles.half}>
              <Input label="City" value={city} onChangeText={setCity} placeholder="Boston" />
            </View>
          </View>
          <RefreshError failure={people.failure} onRetry={people.refresh} />
        </Gutter>
      }
      empty={
        <Gutter>
          <Async state={people.state} onRetry={people.refresh}>
            {() => (
              <EmptyState title={filtered ? 'Nobody matches' : 'Nobody here yet'}>
                {filtered
                  ? 'Try fewer filters, or another name, sport or city.'
                  : 'People in the Team IMPACT community show up here.'}
              </EmptyState>
            )}
          </Async>
        </Gutter>
      }
      footer={
        <PageFooter
          loading={people.loadingMore}
          failure={people.failure}
          caughtUp={people.caughtUp}
          onRetry={people.retryMore}
        />
      }
      onEndReached={people.loadMore}
      refreshing={people.refreshing}
      onRefresh={people.refresh}
    />
  );
}

const useStyles = makeStyles((t) => ({
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.snug,
    minHeight: layout.buttonHeight.md,
    paddingHorizontal: spacing.md,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: t.field.border,
    backgroundColor: t.field.bg,
  },
  input: {
    ...typeStyle(typography.body),
    lineHeight: undefined,
    flex: 1,
    minHeight: layout.buttonHeight.md,
    color: t.text.primary,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  pair: { flexDirection: 'row', gap: spacing.sm },
  half: { flex: 1 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.xs },
}));
