import { expect, it } from 'vitest';
import type { CalendarEvent } from '@team-impact/contracts';
import { groupEvents, nextEventTiming } from './eventGroups';

const now = new Date('2026-12-07T18:00:00Z');
const event = (
  startsAt: string,
  endsAt: string | null = null,
  myRsvp: CalendarEvent['myRsvp'] = 'going',
  kind: CalendarEvent['community']['kind'] = 'team',
): CalendarEvent => ({ startsAt, endsAt, myRsvp, community: { kind } }) as CalendarEvent;

it('puts the first event still happening or yet to start first and sorts past events newest first', () => {
  const oldest = event('2026-12-02T18:00:00Z');
  const finished = event('2026-12-07T16:00:00Z', now.toISOString());
  const underway = event('2026-12-06T18:00:00Z', '2026-12-07T19:00:00Z');
  const near = event('2026-12-07T14:30:00-05:00');
  const far = event('2026-12-07T20:00:00Z');
  const events = [oldest, far, finished, near, underway];

  expect(groupEvents(events, 'all', now.getTime())).toEqual({
    hero: underway,
    upcoming: [underway, near, far],
    past: [finished, oldest],
  });
  expect(events).toEqual([oldest, far, finished, near, underway]);
  expect(nextEventTiming(underway, now)).toBe('now');
});

it('uses the start as the cutoff when there is no end and returns no hero for an all-past list', () => {
  const past = event(now.toISOString());
  expect(groupEvents([past], 'all', now.getTime())).toEqual({
    hero: undefined,
    upcoming: [],
    past: [past],
  });
});

it('only includes upcoming Going events and keeps the hero independent of the list filter', () => {
  const past = event('2026-12-06T18:00:00Z');
  const next = event('2026-12-08T18:00:00Z', null, 'maybe', 'interest');
  const going = event('2026-12-09T18:00:00Z');
  const events = [past, next, going];

  expect(groupEvents(events, 'going', now.getTime())).toEqual({
    hero: next,
    upcoming: [going],
    past: [],
  });
  expect(groupEvents(events, 'team', now.getTime())).toEqual({
    hero: next,
    upcoming: [going],
    past: [past],
  });
});
