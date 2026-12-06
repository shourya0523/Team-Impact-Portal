import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import type { RecruiterListEntry } from '@team-impact/contracts';
import { spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { shortDate } from '@/components/format';
import { filtersSummary, ListDot, openDeck, useIdentityFilter } from '@/components/lists/kit';
import { PersonLine } from '@/components/team/kit';
import { Async, EmptyState, Gutter, Info, Screen, SectionLabel } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { Button, makeStyles, Text } from '@/ui';

/** "Added by Elena Ward Dec 3", or just the date once they've left. */
const addedLine = (e: RecruiterListEntry) =>
  `Added ${e.addedBy ? `by ${e.addedBy.firstName} ${e.addedBy.lastName} ` : ''}${shortDate(e.addedAt)}`;

/**
 * "/lists/[id]": one list: its note, its filters (editable), the athletes saved to it and a way into
 * its deck. Athletes who turned recruiting off stay as "No longer available", with nothing about
 * them shown.
 */
export default function ListDetail() {
  const styles = useStyles();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { state, reload } = useApi(() => api.list(id), [id]);
  const identity = useIdentityFilter();
  // Back from the deck or the filters: the entries and filters may have changed.
  useFocusEffect(reload);
  const name = state.status === 'ready' ? state.data.name : 'List';
  return (
    <Screen
      back="Lists"
      eyebrow="List"
      title={name}
      accent={name.split(' ').pop()}
      footer={
        state.status === 'ready' && (
          <Button label="Review cards" icon="flip" onPress={() => openDeck(id)} />
        )
      }
    >
      <Async state={state} onRetry={reload}>
        {(l) => (
          <>
            <Gutter gap="sm">
              {l.note && <Text color="secondary">{l.note}</Text>}
              <View style={styles.filters}>
                <ListDot color={l.color} />
                <Text variant="small" color="secondary" style={styles.grow}>
                  {filtersSummary(l.filters, identity.communities)}
                </Text>
                <Button
                  label="Edit filters"
                  variant="secondary"
                  size="sm"
                  icon="filter"
                  onPress={() =>
                    router.push(
                      { pathname: '/review/filters', params: { listId: l.id } },
                      { withAnchor: true },
                    )
                  }
                />
              </View>
              {l.owner && (
                <Text variant="small" color="muted">
                  {`Made by ${l.owner.firstName} ${l.owner.lastName}`}
                </Text>
              )}
            </Gutter>
            <View style={styles.group}>
              <SectionLabel>{`Saved · ${l.entries.length}`}</SectionLabel>
              {l.entries.length === 0 ? (
                <Gutter>
                  <EmptyState title="Nobody saved yet">
                    Review the cards that match this list and save the ones you want to follow up.
                  </EmptyState>
                </Gutter>
              ) : (
                <View>
                  {l.entries.map((e, i) =>
                    e.available ? (
                      <PersonLine
                        key={e.id}
                        name={`${e.card.firstName} ${e.card.lastName}`}
                        uri={e.card.photoUrl}
                        detail={[
                          e.card.classYear ? `Class of ${e.card.classYear}` : null,
                          e.card.team?.sport,
                          e.card.major,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                        top={i > 0}
                        onPress={() =>
                          router.push(
                            { pathname: '/review/athletes/[id]', params: { id: e.card.athleteId } },
                            { withAnchor: true },
                          )
                        }
                      >
                        <Text variant="small" color="muted">
                          {addedLine(e)}
                        </Text>
                        {e.latestNote && (
                          <Text variant="small" color="secondary" numberOfLines={2}>
                            {e.latestNote.text}
                          </Text>
                        )}
                      </PersonLine>
                    ) : (
                      <PersonLine
                        key={e.id}
                        name="No longer available"
                        detail={addedLine(e)}
                        top={i > 0}
                      />
                    ),
                  )}
                </View>
              )}
            </View>
            <Gutter>
              <Info label="Who sees this list">
                Everyone at your company. Athletes are never told they’re on a list.
              </Info>
            </Gutter>
          </>
        )}
      </Async>
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  filters: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  grow: { flex: 1 },
  group: { gap: spacing.sm },
}));
