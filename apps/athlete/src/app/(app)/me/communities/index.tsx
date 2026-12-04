import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { canJoinCommunity, type Community } from '@team-impact/contracts';
import { alpha, layout, radius, spacing, typography } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { creatableKinds, KIND_LABEL } from '@/components/format';
import { Async, Chip, ErrorText, Gutter, Screen, SectionLabel } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { useRole } from '@/navigation/role';
import { monogram } from '@/theme';
import {
  Button,
  GlassPanel,
  Icon,
  LitBorder,
  makeStyles,
  panel,
  Pill,
  Text,
  typeStyle,
  useTheme,
  type IconName,
} from '@/ui';

/** The tile's monogram band (mock-up `tile`, 84) and its kind badge. */
const BAND = layout.app.photo / 5;
const BADGE = spacing.xl;
const ROW_TILE = spacing['2xl'];

const KIND_ICON: Record<Community['kind'], IconName> = {
  team: 'people',
  team_impact: 'horn',
  interest: 'star',
  medical: 'heart',
};

const iconFor = (x: Community): IconName =>
  x.kind === 'interest' && x.official ? 'check-circle' : KIND_ICON[x.kind];

/** Interest and medical communities set to private at creation (PRD v2.3). */
const isPrivate = (x: Community) => (x.kind === 'interest' || x.kind === 'medical') && x.private;

const subtitle = (x: Community) => {
  const members = `${x.memberCount} members`;
  if (x.kind === 'team_impact') return 'Everyone · news';
  if (x.kind === 'team') return `Team · ${members}`;
  if (x.kind === 'medical' && x.myMembership) return 'Medical · only you see you’re in it';
  if (x.kind === 'interest' && x.official) return `Official · ${members}`;
  const kind = x.kind === 'medical' ? 'Medical' : 'Interest';
  return `${kind}${isPrivate(x) ? ' · private' : ''} · ${members}`;
};

const mono = (x: Community) => (x.kind === 'team_impact' ? 'TI' : monogram(x.name));

const open = (id: string) => router.push({ pathname: '/me/communities/[id]', params: { id } });

/**
 * One of your communities (mock-up `tile`): a glass card with a monogram band, the kind's badge, a
 * Private pill when it is one, and your team's tile lit on its edge.
 */
function Tile({ x }: { x: Community }) {
  const styles = useStyles();
  const theme = useTheme();
  const face = (
    <>
      <View style={styles.band}>
        <Text
          variant="decor"
          size="md"
          numberOfLines={1}
          accessibilityElementsHidden
          importantForAccessibility="no"
          style={[styles.monogram, { color: alpha(theme.text.primary, 0.16) }]}
        >
          {mono(x)}
        </Text>
        {isPrivate(x) && (
          <View style={styles.private}>
            <Pill label="Private" tone="warn" caps={false} />
          </View>
        )}
        <View style={styles.badge}>
          <Icon name={iconFor(x)} size={18} strokeWidth={2} />
        </View>
      </View>
      <View style={styles.tileText}>
        <Text variant="body" weight="semibold" numberOfLines={2}>
          {x.name}
        </Text>
        <Text variant="small" color="muted">
          {subtitle(x)}
        </Text>
      </View>
    </>
  );
  const label = isPrivate(x) ? `${x.name}, private` : x.name;
  if (x.kind === 'team') {
    return (
      <LitBorder
        onPress={() => open(x.id)}
        accessibilityLabel={label}
        style={styles.tile}
        contentStyle={styles.tileInner}
      >
        {face}
      </LitBorder>
    );
  }
  return (
    <Pressable
      onPress={() => open(x.id)}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.tile, styles.glass, pressed && styles.pressed]}
    >
      {face}
    </Pressable>
  );
}

/**
 * "/me/communities": yours first, then ones to join; private ones take a request the creator
 * approves. Teens and recruiters never get medical communities from the API; parents can create
 * medical ones only (PRD §5). With the medical switch off, the kind is offered to no one (PRD §11).
 */
export default function Communities() {
  const styles = useStyles();
  const theme = useTheme();
  const { role, me } = useRole();
  const { state, reload } = useApi(() => api.communities());
  const flags = useApi(() => api.flags());
  // Until the flags load (or if they fail), medical counts as off.
  const kinds = creatableKinds(me, flags.state.status === 'ready' ? flags.state.data : undefined);
  const [query, setQuery] = useState('');
  const [joining, setJoining] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const join = (id: string) => {
    setJoining(id);
    setError(null);
    api
      .joinCommunity(id)
      .then(reload, (e: Error) => setError(e.message))
      .finally(() => setJoining(null));
  };

  return (
    <Screen back="Me" title="Communities" accent="communities">
      <Gutter>
        <View style={styles.search}>
          <Icon name="search" size={22} color={theme.text.muted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Find a community"
            placeholderTextColor={theme.field.placeholder}
            accessibilityLabel="Search communities"
            style={styles.searchInput}
          />
        </View>
      </Gutter>
      <Async state={state}>
        {(all) => {
          // Name or description, so a private community is findable by what it's for (PRD v2.3).
          const q = query.trim().toLowerCase();
          const match = (x: Community) =>
            x.name.toLowerCase().includes(q) || x.about.toLowerCase().includes(q);
          const mine = all.filter((x) => x.myMembership && match(x));
          const others = all.filter((x) => !x.myMembership && match(x));
          return (
            <>
              <View style={styles.group}>
                <SectionLabel>{`Yours · ${mine.length}`}</SectionLabel>
                <Gutter>
                  <View style={styles.grid}>
                    {mine.map((x) => (
                      <Tile key={x.id} x={x} />
                    ))}
                  </View>
                </Gutter>
              </View>
              {others.length > 0 && (
                <View style={styles.group}>
                  <SectionLabel>Discover</SectionLabel>
                  {error && (
                    <Gutter>
                      <ErrorText>{error}</ErrorText>
                    </Gutter>
                  )}
                  <View>
                    {others.map((x) => (
                      // The name opens the page; the action beside it is its own button.
                      <View key={x.id} style={styles.row}>
                        <Pressable
                          onPress={() => open(x.id)}
                          accessibilityRole="button"
                          accessibilityLabel={x.name}
                          style={({ pressed }) => [styles.rowMain, pressed && styles.pressed]}
                        >
                          <View style={styles.rowTile}>
                            <Text variant="numeral" size="xs" accessibilityRole="none">
                              {mono(x)}
                            </Text>
                          </View>
                          <View style={styles.rowText}>
                            <Text variant="lead" weight="semibold" numberOfLines={1}>
                              {x.name}
                            </Text>
                            <Text variant="small" color="muted">
                              {subtitle(x)}
                            </Text>
                          </View>
                        </Pressable>
                        {role &&
                          canJoinCommunity(role, x.kind) &&
                          ((x.kind === 'interest' || x.kind === 'medical') && x.myJoinRequest ? (
                            <Chip label="Requested" icon="check" selected disabled />
                          ) : (
                            <Chip
                              selected={false}
                              label={
                                joining === x.id
                                  ? 'Sending…'
                                  : isPrivate(x)
                                    ? 'Ask to join'
                                    : 'Join'
                              }
                              accessibilityLabel={`${isPrivate(x) ? 'Ask to join' : 'Join'} ${x.name}`}
                              disabled={joining === x.id}
                              onPress={() => join(x.id)}
                            />
                          ))}
                      </View>
                    ))}
                  </View>
                </View>
              )}
              {kinds.length > 0 && (
                <Gutter>
                  <GlassPanel style={styles.create}>
                    <Text variant="display" size="sm" accessibilityRole="header">
                      Start a community
                    </Text>
                    <Text variant="small" color="muted">
                      {kinds.length > 1 ? 'Interest or medical.' : `${KIND_LABEL[kinds[0]!]}.`}{' '}
                      Names are checked first.
                    </Text>
                    <Button
                      label="Create community"
                      icon="plus"
                      variant="secondary"
                      onPress={() => router.push('/me/communities/new')}
                    />
                  </GlassPanel>
                </Gutter>
              )}
            </>
          );
        }}
      </Async>
    </Screen>
  );
}

const useStyles = makeStyles((t) => ({
  pressed: { opacity: 0.85 },
  group: { gap: spacing.sm },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.snug,
    minHeight: layout.buttonHeight.md,
    paddingHorizontal: spacing.md,
    borderRadius: radius.box,
    backgroundColor: t.field.bg,
    borderWidth: 1,
    borderColor: t.stage.panelEdge,
  },
  searchInput: {
    ...typeStyle(typography.body),
    flex: 1,
    color: t.text.primary,
    minHeight: layout.minTouchTarget,
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.snug },
  tile: { width: '47%', flexGrow: 1, flexBasis: '47%', maxWidth: '50%' },
  glass: { ...panel(t), borderRadius: radius.box, overflow: 'hidden' },
  tileInner: { flexGrow: 1 },
  band: {
    height: BAND,
    backgroundColor: alpha(t.text.primary, 0.06),
    overflow: 'hidden',
  },
  monogram: { position: 'absolute', right: spacing.tight, bottom: -spacing.lg },
  private: { position: 'absolute', left: spacing.sm, top: spacing.sm },
  badge: {
    position: 'absolute',
    right: spacing.sm,
    top: spacing.sm,
    width: BADGE,
    height: BADGE,
    borderRadius: radius.control,
    backgroundColor: t.glass.light.top,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileText: {
    paddingHorizontal: spacing.snug,
    paddingTop: spacing.sm + spacing['2xs'],
    paddingBottom: spacing.snug,
    gap: spacing['2xs'],
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.snug,
    borderTopWidth: 1,
    borderTopColor: t.hairline,
  },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  rowText: { flex: 1, gap: spacing['2xs'] },
  rowTile: {
    width: ROW_TILE,
    height: ROW_TILE,
    borderRadius: radius.box,
    backgroundColor: t.stage.tile,
    alignItems: 'center',
    justifyContent: 'center',
  },
  create: { padding: spacing.md, gap: spacing.snug },
}));
