import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import type { CalendarEvent } from '@team-impact/contracts';
import { spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { EventRow, NextUp, type Rsvp } from '@/components/feed/events';
import { Async, EmptyState, Gutter, Screen, Segmented } from '@/components/ui';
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
  const { state } = useApi(() => api.events());
  const [show, setShow] = useState<Show>('all');
  // RSVPs stay on the device until the RSVP endpoint lands.
  const [rsvp, setRsvp] = useState<Rsvp>({});
  const canCreate = role !== 'parent' && role !== 'teen';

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
      <Async state={state}>
        {(events) => {
          if (!events.length) {
            return (
              <Gutter>
                <EmptyState title="Nothing on the calendar yet">
                  Events from your team and communities show up here.
                </EmptyState>
              </Gutter>
            );
          }
          const isGoing = (e: CalendarEvent) => (rsvp[e.id] ?? e.myRsvp) === 'going';
          const list = events.filter((e) =>
            show === 'all' ? true : show === 'going' ? isGoing(e) : e.community.kind === 'team',
          );
          return (
            <>
              <NextUp event={events[0]!} rsvp={rsvp} setRsvp={setRsvp} />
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
