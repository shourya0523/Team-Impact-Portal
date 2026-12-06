import { router, useFocusEffect } from 'expo-router';
import { View } from 'react-native';
import { spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { ListRow, openDeck } from '@/components/lists/kit';
import { Async, EmptyState, Gutter, Info, Screen, SectionLabel } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { Button, makeStyles } from '@/ui';

/**
 * "/review" (mock-up Review): Quick review starts by picking a list (open community §6). A list is
 * a screening pipeline: its filters decide which open cards its deck shows. "New list" makes one
 * (name, colour, note and filters) and goes straight to its deck.
 */
export default function QuickReview() {
  const styles = useStyles();
  const { state, reload } = useApi(() => api.lists());
  // Back from a deck or a new list: counts and lists may have changed.
  useFocusEffect(reload);
  const newList = () => router.push({ pathname: '/lists/new', params: { then: 'review' } });
  return (
    <Screen
      eyebrow="Recruiter"
      title="Quick review"
      accent="review"
      right={
        <Button label="New list" variant="secondary" size="sm" icon="plus" onPress={newList} />
      }
    >
      <Gutter>
        <Info label="Who appears here">
          Only athletes with a published card who are open to recruiting. Each list shows the cards
          that match its filters, one at a time.
        </Info>
      </Gutter>
      <Async state={state} onRetry={reload}>
        {(lists) =>
          lists.length === 0 ? (
            <Gutter>
              <EmptyState
                title="Start with a list"
                action={{ label: 'New list', onPress: newList }}
              >
                A list is what you’re screening for: a role, a team or a hiring cycle, with the
                filters that fit it.
              </EmptyState>
            </Gutter>
          ) : (
            <View style={styles.group}>
              <SectionLabel>Pick a list to review</SectionLabel>
              <View>
                {lists.map((l, i) => (
                  <ListRow key={l.id} list={l} top={i > 0} onPress={() => openDeck(l.id)} />
                ))}
              </View>
            </View>
          )
        }
      </Async>
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  group: { gap: spacing.sm },
}));
