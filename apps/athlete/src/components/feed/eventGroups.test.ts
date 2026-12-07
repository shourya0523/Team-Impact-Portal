import { expect, it } from 'vitest';
import type { CalendarEvent } from '@team-impact/contracts';
import { groupEvents, nextEventTiming } from './eventGroups';

const now = new Date('2026-12-07T18:00:00Z');
const event = (
  startsAt: string,
  endsAt: string | null = null,
  myRsvp: CalendarEvent['myRsvp'] = 'going',
  kind: CalendarEvent['community']['kind'] = 'team',
  moderation: CalendarEvent['moderation'] = 'approved',
): CalendarEvent =>
  ({ startsAt, endsAt, myRsvp, moderation, community: { kind } }) as CalendarEvent;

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

it('moves an event without an end from upcoming to past two hours after its start', () => {
  const open = event('2026-12-07T16:00:00Z');
  expect(groupEvents([open], 'all', now.getTime() - 1)).toEqual({
    hero: open,
    upcoming: [open],
    past: [],
  });
  expect(groupEvents([open], 'all', now.getTime())).toEqual({
    hero: undefined,
    upcoming: [],
    past: [open],
  });
});

it('keeps pending events in the list and picks the first approved event as the hero', () => {
  const pending = event('2026-12-08T18:00:00Z', null, 'going', 'team', 'in_review');
  const approved = event('2026-12-09T18:00:00Z');
  expect(groupEvents([approved, pending], 'all', now.getTime())).toEqual({
    hero: approved,
    upcoming: [pending, approved],
    past: [],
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
