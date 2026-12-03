import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import type { CalendarEvent } from '@team-impact/contracts';
import { radius, spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { fromNow, monthDay, ROLE_LABEL } from '@/components/format';
import { Async, Gutter, Screen, Segmented } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { useRole } from '@/navigation/role';
import { KIND_STYLE } from '@/theme';
import { Button, Card, Icon, LitEdge, Pill, Text, makeStyles, reading } from '@/ui';

type Show = 'all' | 'team' | 'going';
type Rsvp = Record<string, 'going' | 'not_going'>;

function NextUp({
  event,
  rsvp,
  setRsvp,
}: {
  event: CalendarEvent;
  rsvp: Rsvp;
  setRsvp: (r: Rsvp) => void;
}) {
  const styles = useStyles();
  const d = monthDay(event.startsAt);
  const answer = rsvp[event.id] ?? event.myRsvp;
  const going = event.goingCount + (answer === 'going' && event.myRsvp !== 'going' ? 1 : 0);
  return (
    <View style={styles.hero}>
      <View style={styles.heroLit}>
        <LitEdge />
      </View>
      <Text variant="decor" size="lg" style={styles.heroDate}>
        {d.day}
      </Text>
      <View style={styles.row}>
        <Pill label="Next up" tone="attention" />
        <Text variant="caption" weight="medium" color="secondary">
          {fromNow(event.startsAt)}
        </Text>
      </View>
      <View style={styles.heroText}>
        <Text variant="display" size="md" accessibilityRole="none">
          {event.title}
        </Text>
        <Text weight="semibold">
          {d.weekday}, {d.month.charAt(0) + d.month.slice(1).toLowerCase()} {d.day} · {d.time}
        </Text>
        <View style={styles.place}>
          <Icon name="pin" size={14} />
          <Text variant="caption" color="secondary" style={styles.grow} numberOfLines={1}>
            {event.location}
          </Text>
        </View>
      </View>
      <View style={styles.between}>
        <Text variant="caption" weight="semibold">
          {going} going
        </Text>
        <Text variant="caption" color="secondary">
          By {event.host.firstName} {event.host.lastName} · {ROLE_LABEL[event.host.role]}
        </Text>
      </View>
      <View style={styles.row}>
        <Button
          label="Going"
          icon={answer === 'going' ? 'check' : undefined}
          variant={answer === 'going' ? 'primary' : 'secondary'}
          stretch
          onPress={() => setRsvp({ ...rsvp, [event.id]: 'going' })}
        />
        <Button
          label="Can't make it"
          variant="secondary"
          stretch
          onPress={() => setRsvp({ ...rsvp, [event.id]: 'not_going' })}
        />
      </View>
    </View>
  );
}

function EventRow({ event, going }: { event: CalendarEvent; going: boolean }) {
  const styles = useStyles();
  const d = monthDay(event.startsAt);
  const k = KIND_STYLE[event.community.kind];
  return (
    <Card
      onPress={() => router.push({ pathname: '/events/[id]', params: { id: event.id } })}
      label={event.title}
      style={styles.eventRow}
    >
      <View style={[styles.tile, { backgroundColor: k.band }]}>
        <Text variant="eyebrow" color={k.onBand}>
          {d.month}
        </Text>
        <Text variant="display" size="sm" color={k.onBand} accessibilityRole="none">
          {d.day}
        </Text>
      </View>
      <View style={styles.eventText}>
        <Text variant="eyebrow" color="secondary" numberOfLines={1}>
          {event.community.name}
        </Text>
        <Text weight="semibold">{event.title}</Text>
        <Text variant="small" color="secondary" numberOfLines={1}>
          {d.weekday} · {d.time} · {event.location}
        </Text>
        <Text variant="caption" weight="medium" color="muted">
          By {event.host.firstName} {event.host.lastName} · {ROLE_LABEL[event.host.role]} ·{' '}
          {event.goingCount} going
        </Text>
      </View>
      {going && <Pill label="Going" />}
    </Card>
  );
}

/** "/events": what's coming up in your communities. Each event shows who made it and their role. */
export default function Events() {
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
      <Gutter>
        <Async state={state}>
          {(events) => {
            if (!events.length) {
              return (
                <Text variant="small" color="secondary">
                  Nothing on the calendar yet.
                </Text>
              );
            }
            const [next, ...rest] = events;
            const isGoing = (e: CalendarEvent) => (rsvp[e.id] ?? e.myRsvp) === 'going';
            const list = rest.filter((e) =>
              show === 'all' ? true : show === 'going' ? isGoing(e) : e.community.kind === 'team',
            );
            return (
              <>
                <NextUp event={next!} rsvp={rsvp} setRsvp={setRsvp} />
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
                {list.map((e) => (
                  <EventRow key={e.id} event={e} going={isGoing(e)} />
                ))}
                {list.length === 0 && (
                  <Text variant="small" color="secondary">
                    Nothing here yet.
                  </Text>
                )}
              </>
            );
          }}
        </Async>
      </Gutter>
    </Screen>
  );
}

const TILE_WIDTH = 64;
const TILE_HEIGHT = 72;

const useStyles = makeStyles((t) => ({
  hero: {
    ...reading(t),
    borderRadius: radius.box,
    padding: spacing.md,
    gap: spacing.md,
    overflow: 'hidden',
  },
  heroDate: { position: 'absolute', right: -6, top: -22, color: t.tint.pressed },
  heroLit: { position: 'absolute', top: 0, left: 0, right: 0 },
  heroText: { gap: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  place: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  grow: { flex: 1 },
  eventRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  eventText: { flex: 1, gap: spacing.xs },
  tile: {
    width: TILE_WIDTH,
    height: TILE_HEIGHT,
    borderRadius: radius.box,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
