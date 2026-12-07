import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import type { CalendarEvent } from '@team-impact/contracts';
import { spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { describeError } from '@/api/errors';
import { groupEvents, nextEventTiming, type EventFilter } from '@/components/feed/eventGroups';
import { EventRow, NextUp, type HeroRsvp } from '@/components/feed/events';
import { Async, ErrorText, Gutter, Screen, SectionLabel, Segmented } from '@/components/ui';
import { useFocusedApi } from '@/hooks/useApi';
import { useRole } from '@/navigation/role';
import { Button, makeStyles, Text } from '@/ui';

/**
 * "/events": what's coming up in your communities (mock-up HfEvents). The next one leads as the
 * hero; the list under it shows every event, filtered by the segments. Each event shows who made
 * it and their role.
 */
export default function Events() {
  const styles = useStyles();
  const { role } = useRole();
  const { state, reload } = useFocusedApi(() => api.events());
  const [show, setShow] = useState<EventFilter>('all');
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
  useFocusEffect(useCallback(() => setRsvpError(null), []));

  const saveRsvp = async (event: CalendarEvent, status: HeroRsvp) => {
    if (saving.current) return;
    saving.current = true;
    setRsvpError(null);
    try {
      setSaved(await api.rsvp(event.id, status));
    } catch (error) {
      setRsvpError(describeError(error));
      reload();
    } finally {
      saving.current = false;
    }
  };

  return (
    <Screen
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
          const now = new Date();
          const { hero, upcoming, past } = groupEvents(events, show, now.getTime());
          return (
            <>
              {hero ? (
                <NextUp
                  event={hero}
                  timing={nextEventTiming(hero, now)}
                  onRsvp={(status) => void saveRsvp(hero, status)}
                />
              ) : upcoming.length === 0 ? (
                <Gutter>
                  <Text color="muted">No upcoming events.</Text>
                </Gutter>
              ) : null}
              {rsvpError && (
                <Gutter>
                  <ErrorText>{rsvpError}</ErrorText>
                </Gutter>
              )}
              {events.length > 0 && (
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
              )}
              {upcoming.length > 0 && (
                <View>
                  <SectionLabel>Upcoming</SectionLabel>
                  {upcoming.map((event) => (
                    <EventRow key={event.id} event={event} />
                  ))}
                </View>
              )}
              {past.length > 0 && (
                <View>
                  <SectionLabel>Past</SectionLabel>
                  {past.map((event) => (
                    <EventRow key={event.id} event={event} past />
                  ))}
                </View>
              )}
              {upcoming.length === 0 && past.length === 0 && show !== 'all' && (
                <Gutter>
                  <Text color="muted">
                    {show === 'going' ? 'No upcoming events you’re going to.' : 'No team events.'}
                  </Text>
                </Gutter>
              )}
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
