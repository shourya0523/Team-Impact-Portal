import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import type { CalendarEvent } from '@team-impact/contracts';
import { spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { EventRow, NextUp, type HeroRsvp } from '@/components/feed/events';
import { Async, EmptyState, ErrorText, Gutter, Screen, Segmented } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { useRole } from '@/navigation/role';
import { Button, makeStyles } from '@/ui';

type Show = 'all' | 'team' | 'going';

/**
 * "/events": what's coming up in your communities (mock-up HfEvents). The next one leads as the
 * hero; the list under it shows every event, filtered by the segments. Each event shows who made
 * it and their role.
 */
export default function Events() {
  const styles = useStyles();
  const { role } = useRole();
  const { state, reload } = useApi(() => api.events());
  const [show, setShow] = useState<Show>('all');
  const [saved, setSaved] = useState<CalendarEvent | null>(null);
  const [rsvpError, setRsvpError] = useState<string | null>(null);
  const saving = useRef(false);
  const canCreate = role !== 'parent' && role !== 'teen';

  // Keep the saved answer on screen until the reloaded list arrives.
  const loaded = state.status === 'ready' ? state.data : undefined;
  useEffect(() => setSaved(null), [loaded]);

  const refresh = useCallback(() => {
    setRsvpError(null);
    return reload();
  }, [reload]);
  useFocusEffect(refresh);

  const saveRsvp = async (event: CalendarEvent, status: HeroRsvp) => {
    if (saving.current) return;
    saving.current = true;
    setRsvpError(null);
    try {
      setSaved(await api.rsvp(event.id, status));
    } catch {
      setRsvpError("Couldn't save your RSVP. Try again.");
    } finally {
      saving.current = false;
    }
  };

  return (
    <Screen
      eyebrow="This week"
      title="Events"
      accent="Events"
      right={
        canCreate && (
          <Button
            label="New event"
            variant="secondary"
            size="sm"
            icon="plus"
            onPress={() => router.push('/events/new')}
          />
        )
      }
    >
      <Async state={state} onRetry={refresh}>
        {(rows) => {
          const events = saved
            ? rows.map((event) => (event.id === saved.id ? saved : event))
            : rows;
          if (!events.length) {
            return (
              <Gutter>
                <EmptyState title="Nothing on the calendar yet">
                  Events from your team and communities show up here.
                </EmptyState>
              </Gutter>
            );
          }
          const hero = events[0]!;
          const isGoing = (e: CalendarEvent) => e.myRsvp === 'going';
          const list = events.filter((e) =>
            show === 'all' ? true : show === 'going' ? isGoing(e) : e.community.kind === 'team',
          );
          return (
            <>
              <NextUp event={hero} onRsvp={(status) => void saveRsvp(hero, status)} />
              {rsvpError && (
                <Gutter>
                  <ErrorText>{rsvpError}</ErrorText>
                </Gutter>
              )}
              <View style={styles.filter}>
                <Segmented
                  label="Which events"
                  value={show}
                  onChange={setShow}
                  options={[
                    { value: 'all', label: 'All' },
                    { value: 'team', label: 'My team' },
                    { value: 'going', label: 'Going' },
                  ]}
                />
              </View>
              <View>
                {list.map((e) => (
                  <EventRow key={e.id} event={e} going={isGoing(e)} />
                ))}
                {list.length === 0 && (
                  <Gutter>
                    <EmptyState title="Nothing here yet" />
                  </Gutter>
                )}
              </View>
            </>
          );
        }}
      </Async>
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  filter: { paddingHorizontal: spacing.md, paddingTop: spacing.xs },
}));
