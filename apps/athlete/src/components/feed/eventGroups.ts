import { isEventEnded, type CalendarEvent } from '@team-impact/contracts';
import { fromNow } from '../format';

export type EventFilter = 'all' | 'team' | 'going';

export function groupEvents(events: readonly CalendarEvent[], show: EventFilter, now: number) {
  const sorted = [...events].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  const upcoming: CalendarEvent[] = [];
  const past: CalendarEvent[] = [];
  for (const event of sorted) {
    (isEventEnded(event, now) ? past : upcoming).push(event);
  }
  const isTeam = (event: CalendarEvent) => event.community.kind === 'team';
  return {
    hero: upcoming.find((event) => event.moderation === 'approved'),
    upcoming:
      show === 'going'
        ? upcoming.filter((event) => event.myRsvp === 'going')
        : show === 'team'
          ? upcoming.filter(isTeam)
          : upcoming,
    past: (show === 'going' ? [] : show === 'team' ? past.filter(isTeam) : past).reverse(),
  };
}

/** A multi-day event can still be happening even when its start was yesterday. */
export const nextEventTiming = (event: CalendarEvent, now: Date) =>
  Date.parse(event.startsAt) <= now.getTime() ? 'now' : fromNow(event.startsAt, now);
