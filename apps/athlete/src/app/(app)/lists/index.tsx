import { router, useFocusEffect } from 'expo-router';
import { View } from 'react-native';
import { spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { ListRow } from '@/components/lists/kit';
import { Async, EmptyState, Gutter, Screen, SectionLabel } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { Button, makeStyles } from '@/ui';

/**
 * "/lists" (mock-up Lists): your company's lists, each a screening pipeline with its filters, how
 * many athletes are saved to it and who made it. A row opens the list.
 */
export default function RecruiterLists() {
  const styles = useStyles();
  const { state, reload } = useApi(() => api.lists());
  useFocusEffect(reload);
  const newList = () => router.push('/lists/new');
  return (
    <Screen
      eyebrow="Recruiter"
      title="Lists"
      accent="lists"
      right={
        <Button label="New list" variant="secondary" size="sm" icon="plus" onPress={newList} />
      }
    >
      <Async state={state} onRetry={reload}>
        {(lists) =>
          lists.length === 0 ? (
            <Gutter>
              <EmptyState title="No lists yet" action={{ label: 'New list', onPress: newList }}>
                Make a list for what you’re screening for, then review the cards that match it.
              </EmptyState>
            </Gutter>
          ) : (
            <View style={styles.group}>
              <SectionLabel>{`Your company · ${lists.length}`}</SectionLabel>
              <View>
                {lists.map((l, i) => (
                  <ListRow
                    key={l.id}
                    list={l}
                    top={i > 0}
                    onPress={() => router.push({ pathname: '/lists/[id]', params: { id: l.id } })}
                  />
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
