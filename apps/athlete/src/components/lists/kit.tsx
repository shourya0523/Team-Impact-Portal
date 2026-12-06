import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import {
  type Community,
  DIVISIONS,
  REGIONS,
  type RecruiterList,
  type RecruiterSearchFilters,
  type Region,
} from '@team-impact/contracts';
import { colors, layout, spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { Chip, SectionLabel } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { Icon, Input, makeStyles, Text, useTheme } from '@/ui';

/** Colours a recruiter can tag a list with: token values, stored on the list as hex (as the portal). */
export const LIST_COLORS = [
  { label: 'Navy', value: colors.brand },
  { label: 'Red', value: colors.action },
  { label: 'Purple', value: colors.role.parent },
  { label: 'Green', value: colors.role.recruiter },
  { label: 'Teal', value: colors.role.alumni },
  { label: 'Black', value: colors.role.coach },
];

export const REGION_LABEL: Record<Region, string> = {
  northeast: 'Northeast',
  midwest: 'Midwest',
  south: 'South',
  west: 'West',
};

/**
 * Official interest communities (either category) usable as an identity filter, and whether the
 * filter is switched on at all (`identitySearch`). Team communities are never filters. Flags that
 * fail to load count as off.
 */
export const useIdentityFilter = () => {
  const flags = useApi(() => api.flags());
  const on = flags.state.status === 'ready' && flags.state.data.identitySearch;
  const communities = useApi(
    () =>
      on
        ? api.communities().then((all) => all.filter((x) => x.kind === 'interest' && x.official))
        : Promise.resolve<Community[]>([]),
    [on],
  );
  return {
    on,
    communities: communities.state.status === 'ready' ? communities.state.data : [],
  };
};

/** "Class of 2027 · Soccer · Division III · Northeast", or "Every open card" with none set. */
export const filtersSummary = (f: RecruiterSearchFilters, communities: Community[] = []) => {
  const parts = [
    f.classYear ? `Class of ${f.classYear}` : null,
    f.sport ?? null,
    f.division ? `Division ${f.division}` : null,
    f.region ? REGION_LABEL[f.region] : null,
    f.major ?? null,
    f.city ?? null,
    f.experience ?? null,
    f.communityId ? (communities.find((x) => x.id === f.communityId)?.name ?? 'A community') : null,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'Every open card';
};

/** The list's colour as a dot (circles are for dots and avatars only). */
export function ListDot({ color }: { color: string }) {
  const styles = useStyles();
  return <View aria-hidden style={[styles.dot, { backgroundColor: color }]} />;
}

/** One list as a row: its colour, name, how many athletes and what it screens for. */
export function ListRow({
  list,
  onPress,
  sub,
  top = true,
}: {
  list: RecruiterList;
  onPress: () => void;
  sub?: string;
  top?: boolean;
}) {
  const styles = useStyles();
  const theme = useTheme();
  const summary = sub ?? `${list.athleteCount} saved · ${filtersSummary(list.filters)}`;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${list.name}, ${summary}`}
      style={({ pressed }) => [styles.row, top && styles.top, pressed && styles.pressed]}
    >
      <ListDot color={list.color} />
      <View style={styles.grow}>
        <Text variant="lead" weight="semibold" numberOfLines={1}>
          {list.name}
        </Text>
        <Text variant="small" color="muted" numberOfLines={2}>
          {summary}
        </Text>
      </View>
      <Icon name="chevron" size={20} color={theme.text.muted} />
    </Pressable>
  );
}

/** The list colour choice: one chip per token colour, with its dot. */
export function ColorChoice({
  value,
  onChange,
}: {
  value: string;
  onChange: (color: string) => void;
}) {
  const styles = useStyles();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="Colour" style={styles.chips}>
      {LIST_COLORS.map((c) => (
        <View key={c.value} style={styles.colorChip}>
          <ListDot color={c.value} />
          <Chip
            radio
            label={c.label}
            selected={value === c.value}
            onPress={() => onChange(c.value)}
          />
        </View>
      ))}
    </View>
  );
}

/** Text filters as typed: blank means "not set". */
const text = (v: string) => (v.trim() === '' ? undefined : v.trim());

/**
 * A list's filters (open community §6): the recruiter search filters. Class year, sport, division,
 * region and major, and behind the `identitySearch` flag one official community. Controlled: the
 * screen owns the value and saves it.
 */
export function FiltersForm({
  value,
  onChange,
  classYearText,
  onClassYearText,
}: {
  value: RecruiterSearchFilters;
  onChange: (next: RecruiterSearchFilters) => void;
  /** The class year as typed, so a half-typed year isn't lost. */
  classYearText: string;
  onClassYearText: (text: string) => void;
}) {
  const styles = useStyles();
  const identity = useIdentityFilter();
  const set = (patch: Partial<RecruiterSearchFilters>) => onChange({ ...value, ...patch });
  return (
    <View style={styles.form}>
      <View style={styles.pair}>
        <View style={styles.half}>
          <Input
            label="Class year"
            value={classYearText}
            onChangeText={(t) => {
              onClassYearText(t);
              const year = Number(t);
              set({ classYear: t.length === 4 && Number.isInteger(year) ? year : undefined });
            }}
            keyboardType="number-pad"
            maxLength={4}
            placeholder="2027"
          />
        </View>
        <View style={styles.half}>
          <Input
            label="Sport"
            value={value.sport ?? ''}
            onChangeText={(t) => set({ sport: text(t) })}
            placeholder="Soccer"
          />
        </View>
      </View>
      <Input
        label="Major"
        value={value.major ?? ''}
        onChangeText={(t) => set({ major: text(t) })}
        placeholder="Economics"
      />
      <SectionLabel inGutter>Division</SectionLabel>
      <View accessibilityRole="radiogroup" accessibilityLabel="Division" style={styles.chips}>
        {DIVISIONS.map((d) => (
          <Chip
            key={d}
            radio
            label={`Division ${d}`}
            selected={value.division === d}
            onPress={() => set({ division: value.division === d ? undefined : d })}
          />
        ))}
      </View>
      <SectionLabel inGutter>Region</SectionLabel>
      <View accessibilityRole="radiogroup" accessibilityLabel="Region" style={styles.chips}>
        {REGIONS.map((r) => (
          <Chip
            key={r}
            radio
            label={REGION_LABEL[r]}
            selected={value.region === r}
            onPress={() => set({ region: value.region === r ? undefined : r })}
          />
        ))}
      </View>
      {identity.on && identity.communities.length > 0 && (
        <>
          <SectionLabel inGutter>Official community</SectionLabel>
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel="Official community"
            style={styles.chips}
          >
            {identity.communities.map((c) => (
              <Chip
                key={c.id}
                radio
                label={c.name}
                selected={value.communityId === c.id}
                onPress={() => set({ communityId: value.communityId === c.id ? undefined : c.id })}
              />
            ))}
          </View>
          <Text variant="small" color="muted">
            Finds only members who chose to be found through it. Every search using one is logged.
          </Text>
        </>
      )}
    </View>
  );
}

/** Goes to a list's deck, the Review tab's screen for it. */
export const openDeck = (id: string) =>
  router.push({ pathname: '/review/deck/[id]', params: { id } }, { withAnchor: true });

const DOT = spacing.snug;

const useStyles = makeStyles((t) => ({
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.snug,
    minHeight: layout.minTouchTarget,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.snug,
  },
  top: { borderTopWidth: 1, borderTopColor: t.hairline },
  pressed: { backgroundColor: t.tint.pressed },
  grow: { flex: 1, gap: spacing['2xs'] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  colorChip: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  form: { gap: spacing.snug },
  pair: { flexDirection: 'row', gap: spacing.sm },
  half: { flex: 1 },
}));
